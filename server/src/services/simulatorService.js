import { env } from "../config/env.js";
import { Ambulance } from "../models/Ambulance.js";
import { Incident } from "../models/Incident.js";
import { AppError } from "../utils/AppError.js";
import { toGeoJsonPoint } from "../utils/geoUtils.js";
import { emitForwardCorridorAlerts } from "./corridorService.js";
import { transitionIncidentStatus } from "./dispatchService.js";
import { INCIDENT_STATES, isTerminalStatus } from "./incidentFsm.js";
import { metrics } from "./metricsService.js";

const activeSimulations = new Map();

function clearAlertedSockets(io, incidentId, alertedSockets) {
  for (const socketId of alertedSockets.keys()) {
    io?.to(socketId).emit("corridor:clear", {
      incidentId: incidentId.toString(),
      message: "Corridor cleared. Thank you for making way.",
    });
  }
}

export function stopSimulation(incidentId, io = null) {
  const key = incidentId.toString();
  const entry = activeSimulations.get(key);
  if (!entry) {
    return { running: false, stopped: false };
  }

  clearInterval(entry.timer);
  clearAlertedSockets(io, key, entry.alertedSockets);
  activeSimulations.delete(key);
  return { running: false, stopped: true };
}

export function stopAllSimulations(io = null) {
  for (const key of Array.from(activeSimulations.keys())) {
    stopSimulation(key, io);
  }
}

export async function startSimulation(incidentId, io = null) {
  const key = incidentId.toString();
  if (activeSimulations.has(key)) {
    return { running: true, alreadyActive: true };
  }

  let incident = await Incident.findById(incidentId);
  if (!incident) {
    throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }
  if (!incident.assignedAmbulanceId) {
    throw new AppError(
      400,
      "NO_AMBULANCE_ASSIGNED",
      "Assign an ambulance before starting simulation"
    );
  }
  if (isTerminalStatus(incident.status)) {
    throw new AppError(
      400,
      "INCIDENT_TERMINAL",
      "Cannot simulate a resolved or cancelled incident"
    );
  }

  if (incident.status === INCIDENT_STATES.DISPATCHED) {
    incident = await transitionIncidentStatus({
      incidentId,
      nextStatus: INCIDENT_STATES.EN_ROUTE_TO_SCENE,
      note: "Simulation started: ambulance en route to scene",
      actor: null,
    });
    io?.to(`incident:${key}`).emit("incident:updated", { incident });
    io?.emit("incident:updated", { incident });
  }

  const ambulanceId = incident.assignedAmbulanceId._id || incident.assignedAmbulanceId;
  const scenePoints = Array.isArray(incident.routeToScene) ? incident.routeToScene : [];
  const hospitalPoints = Array.isArray(incident.routeToHospital) ? incident.routeToHospital : [];

  const phases = [];
  if (incident.status === INCIDENT_STATES.EN_ROUTE_TO_SCENE && scenePoints.length > 0) {
    phases.push({ name: INCIDENT_STATES.EN_ROUTE_TO_SCENE, points: scenePoints });
  }
  if (hospitalPoints.length > 0) {
    phases.push({ name: INCIDENT_STATES.EN_ROUTE_TO_HOSPITAL, points: hospitalPoints });
  }

  if (phases.length === 0) {
    throw new AppError(400, "NO_ROUTE_AVAILABLE", "Incident has no route points to simulate");
  }

  const state = {
    timer: null,
    alertedSockets: new Map(),
    phaseIndex: 0,
    pointIndex: 0,
    isTicking: false,
  };

  const totalPoints = phases.reduce((sum, p) => sum + p.points.length, 0);
  let elapsedPoints = 0;

  const timer = setInterval(async () => {
    // Guard against overlapping async ticks
    if (state.isTicking) return;
    state.isTicking = true;

    try {
      const currentPhase = phases[state.phaseIndex];
      if (!currentPhase) {
        stopSimulation(key, io);
        return;
      }

      const point = currentPhase.points[state.pointIndex];
      const [lng, lat] = point;
      const incomingTs = new Date();

      // Out-of-order telemetry guard: reject stale GPS timestamps
      const updatedAmb = await Ambulance.findOneAndUpdate(
        {
          _id: ambulanceId,
          $or: [{ locationUpdatedAt: null }, { locationUpdatedAt: { $lte: incomingTs } }],
        },
        {
          $set: {
            location: toGeoJsonPoint(lng, lat),
            locationUpdatedAt: incomingTs,
          },
          $inc: { locationSeq: 1 },
        },
        { new: true }
      );

      if (!updatedAmb) {
        metrics.inc("staleTelemetryDropped");
      }

      elapsedPoints += 1;
      const remainingPoints = Math.max(0, totalPoints - elapsedPoints);
      const etaSeconds = Math.round((remainingPoints * env.SIMULATION_TICK_MS) / 1000);
      const progress = Math.min(1, Number((elapsedPoints / totalPoints).toFixed(2)));

      io?.to(`incident:${key}`).emit("ambulance:moved", {
        incidentId: key,
        phase: currentPhase.name,
        location: point,
        progress,
        etaSeconds,
        seq: updatedAmb?.locationSeq ?? null,
      });

      // Directional forward corridor: alerts ONLY commuters ahead on the upcoming route segment
      state.alertedSockets = await emitForwardCorridorAlerts({
        io,
        incidentId: key,
        routePoints: currentPhase.points,
        currentIndex: state.pointIndex,
        lookAheadMeters: 1200,
        radiusMeters: incident.corridorRadiusMeters || env.CORRIDOR_RADIUS_METERS,
        alertType: "AMBULANCE_APPROACHING",
        message: "Ambulance approaching your lane — please clear path.",
        routeHint: "Move aside safely to keep the emergency corridor open.",
        previouslyAlertedSockets: state.alertedSockets,
      });

      state.pointIndex += 1;

      if (state.pointIndex >= currentPhase.points.length) {
        if (currentPhase.name === INCIDENT_STATES.EN_ROUTE_TO_SCENE) {
          const pickedUp = await transitionIncidentStatus({
            incidentId,
            nextStatus: INCIDENT_STATES.PATIENT_PICKED_UP,
            note: "Ambulance reached accident scene and picked up patient",
            actor: null,
          });
          io?.to(`incident:${key}`).emit("incident:updated", { incident: pickedUp });
          io?.emit("incident:updated", { incident: pickedUp });

          const toHospital = await transitionIncidentStatus({
            incidentId,
            nextStatus: INCIDENT_STATES.EN_ROUTE_TO_HOSPITAL,
            note: "Ambulance en route to nearest hospital",
            actor: null,
          });
          io?.to(`incident:${key}`).emit("incident:updated", { incident: toHospital });
          io?.emit("incident:updated", { incident: toHospital });

          state.phaseIndex += 1;
          state.pointIndex = 0;

          if (!phases[state.phaseIndex]) {
            const resolved = await transitionIncidentStatus({
              incidentId,
              nextStatus: INCIDENT_STATES.RESOLVED,
              note: "Simulation completed: patient arrived safely",
              actor: null,
            });
            io?.to(`incident:${key}`).emit("incident:updated", { incident: resolved });
            io?.emit("incident:updated", { incident: resolved });
            stopSimulation(key, io);
          }
        } else {
          const resolved = await transitionIncidentStatus({
            incidentId,
            nextStatus: INCIDENT_STATES.RESOLVED,
            note: "Patient arrived at hospital; emergency corridor completed",
            actor: null,
          });
          io?.to(`incident:${key}`).emit("incident:updated", { incident: resolved });
          io?.emit("incident:updated", { incident: resolved });
          stopSimulation(key, io);
        }
      }
    } catch (err) {
      if (env.NODE_ENV !== "test") {
        console.error(`[SIMULATOR] Error for incident ${key}:`, err.message);
      }
      stopSimulation(key, io);
    } finally {
      state.isTicking = false;
    }
  }, env.SIMULATION_TICK_MS);

  state.timer = timer;
  activeSimulations.set(key, state);

  return { running: true, alreadyActive: false };
}
