import crypto from "crypto";
import { env } from "../config/env.js";
import { Ambulance } from "../models/Ambulance.js";
import { Hospital } from "../models/Hospital.js";
import { Incident } from "../models/Incident.js";
import { AppError } from "../utils/AppError.js";
import { toGeoJsonPoint } from "../utils/geoUtils.js";
import { assertTransition, INCIDENT_STATES } from "./incidentFsm.js";
import { getRoute } from "./routeService.js";
import { notifyHospitalOnDispatch, notifyOnIncidentCreated } from "./notificationAdapter.js";
import { metrics } from "./metricsService.js";

function populateIncident(query) {
  return query
    .populate("assignedAmbulanceId", "code status location responderId activeIncidentId")
    .populate("targetHospitalId", "name address availableBeds emergencyPhone location");
}

export function serializeIncident(incidentDoc) {
  const obj = incidentDoc.toObject ? incidentDoc.toObject() : { ...incidentDoc };
  delete obj.idempotencyKey;
  delete obj.__v;
  return obj;
}

export function serializePublicIncident(incidentDoc) {
  const obj = serializeIncident(incidentDoc);
  delete obj.reportedBy;
  delete obj.notes;
  return obj;
}

export async function findNearestHospitals([lng, lat], limit = 3) {
  return Hospital.find({
    location: {
      $near: {
        $geometry: toGeoJsonPoint(lng, lat),
      },
    },
  })
    .limit(limit)
    .lean();
}

export async function createIncident({
  user,
  lng,
  lat,
  severity = "HIGH",
  triggerSource = "SOS_BUTTON",
  notes = "",
  idempotencyKey,
}) {
  const existing = await populateIncident(Incident.findOne({ idempotencyKey }));
  if (existing) {
    return { incident: existing, replayed: true };
  }

  const trackingToken = crypto.randomBytes(12).toString("hex");

  let incident;
  try {
    incident = await Incident.create({
      reportedBy: user._id,
      location: toGeoJsonPoint(lng, lat),
      severity,
      triggerSource,
      notes,
      status: INCIDENT_STATES.ACTIVE,
      idempotencyKey,
      trackingToken,
      corridorRadiusMeters: env.CORRIDOR_RADIUS_METERS,
      timeline: [
        {
          status: INCIDENT_STATES.ACTIVE,
          note: `SOS triggered via ${triggerSource}`,
          actorId: user._id,
          timestamp: new Date(),
        },
      ],
    });
  } catch (err) {
    // Handle concurrent duplicate Idempotency-Key race cleanly
    if (err?.code === 11000 && err?.keyPattern?.idempotencyKey) {
      const winner = await populateIncident(Incident.findOne({ idempotencyKey }));
      if (winner) {
        return { incident: winner, replayed: true };
      }
    }
    throw err;
  }

  await notifyOnIncidentCreated(incident, user);
  return { incident, replayed: false };
}

export async function acceptIncident({ incidentId, responderUser, ambulanceId }) {
  const existingIncident = await Incident.findById(incidentId);
  if (!existingIncident) {
    throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }

  const ambulanceQuery = ambulanceId
    ? { _id: ambulanceId, responderId: responderUser._id }
    : { responderId: responderUser._id };

  const targetAmbulance = await Ambulance.findOne(ambulanceQuery);
  if (!targetAmbulance) {
    throw new AppError(404, "AMBULANCE_NOT_FOUND", "No linked ambulance found for responder");
  }

  // Atomically reserve the ambulance before locking the incident
  const reservedAmbulance = await Ambulance.findOneAndUpdate(
    { _id: targetAmbulance._id, status: "AVAILABLE" },
    { $set: { status: "BUSY" } },
    { new: true }
  );

  if (!reservedAmbulance) {
    throw new AppError(409, "AMBULANCE_BUSY", "Your ambulance is already assigned to an incident");
  }

  try {
    // 1. Acquire atomic incident lock BEFORE any external OSRM HTTP call
    //    so losing responders fail immediately (~5ms) without blocking an ambulance.
    const locked = await Incident.findOneAndUpdate(
      {
        _id: incidentId,
        status: INCIDENT_STATES.ACTIVE,
        assignedAmbulanceId: null,
      },
      {
        $set: {
          status: INCIDENT_STATES.DISPATCHED,
          assignedAmbulanceId: reservedAmbulance._id,
        },
        $push: {
          timeline: {
            status: INCIDENT_STATES.DISPATCHED,
            note: `Accepted by ${reservedAmbulance.code}`,
            actorId: responderUser._id,
            timestamp: new Date(),
          },
        },
      },
      { new: true }
    );

    if (!locked) {
      // Lost race: immediately release the reserved ambulance atomically
      metrics.inc("dispatchConflicts409");
      await Ambulance.findByIdAndUpdate(reservedAmbulance._id, {
        $set: { status: "AVAILABLE", activeIncidentId: null },
      });
      throw new AppError(
        409,
        "INCIDENT_ALREADY_DISPATCHED",
        "Incident has already been accepted or is no longer ACTIVE"
      );
    }

    metrics.inc("dispatchAccepted");
    if (locked.createdAt) {
      metrics.recordSosToDispatchMs(Date.now() - new Date(locked.createdAt).getTime());
    }

    await Ambulance.findByIdAndUpdate(reservedAmbulance._id, {
      $set: { activeIncidentId: locked._id },
    });

    // 2. Compute nearest hospital & driving routes AFTER lock is won
    const incidentCoords = locked.location.coordinates;
    const ambulanceCoords = reservedAmbulance.location.coordinates;

    const nearestHospitals = await findNearestHospitals(incidentCoords, 1);
    const nearestHospital = nearestHospitals[0] || null;

    const [sceneRoute, hospitalRoute] = await Promise.all([
      getRoute(ambulanceCoords, incidentCoords),
      nearestHospital
        ? getRoute(incidentCoords, nearestHospital.location.coordinates)
        : Promise.resolve({ points: [], durationSeconds: 0 }),
    ]);

    const updated = await Incident.findByIdAndUpdate(
      locked._id,
      {
        $set: {
          targetHospitalId: nearestHospital?._id || null,
          routeToScene: sceneRoute.points,
          routeToHospital: hospitalRoute.points,
          etaSeconds: sceneRoute.durationSeconds,
        },
      },
      { new: true }
    );

    await notifyHospitalOnDispatch(updated, nearestHospital, reservedAmbulance);

    return populateIncident(Incident.findById(updated._id));
  } catch (err) {
    // Ensure ambulance is freed if any unexpected error happens before lock completion
    const currentAmb = await Ambulance.findById(reservedAmbulance._id);
    if (currentAmb && currentAmb.status === "BUSY" && !currentAmb.activeIncidentId) {
      await Ambulance.findByIdAndUpdate(reservedAmbulance._id, {
        $set: { status: "AVAILABLE", activeIncidentId: null },
      });
    }
    throw err;
  }
}

export async function transitionIncidentStatus({ incidentId, nextStatus, note = "", actor }) {
  const incident = await Incident.findById(incidentId);
  if (!incident) {
    throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }

  // Authorization checks
  if (actor) {
    if (actor.role === "victim") {
      if (incident.reportedBy.toString() !== actor._id.toString()) {
        throw new AppError(403, "FORBIDDEN", "You can only update your own incident");
      }
      if (nextStatus !== INCIDENT_STATES.CANCELLED) {
        throw new AppError(403, "FORBIDDEN", "Victims may only cancel their own incident");
      }
    } else if (actor.role === "responder") {
      const responderAmb = await Ambulance.findOne({ responderId: actor._id });
      if (
        incident.assignedAmbulanceId &&
        (!responderAmb || incident.assignedAmbulanceId.toString() !== responderAmb._id.toString())
      ) {
        throw new AppError(403, "FORBIDDEN", "You are not assigned to this incident");
      }
    } else if (actor.role === "commuter") {
      throw new AppError(403, "FORBIDDEN", "Commuters cannot change incident status");
    }
  }

  assertTransition(incident.status, nextStatus);

  const shouldFreeAmbulance =
    nextStatus === INCIDENT_STATES.RESOLVED ||
    nextStatus === INCIDENT_STATES.CANCELLED ||
    nextStatus === INCIDENT_STATES.ACTIVE;

  const updateFields = { status: nextStatus };
  if (nextStatus === INCIDENT_STATES.ACTIVE) {
    updateFields.assignedAmbulanceId = null;
    updateFields.targetHospitalId = null;
    updateFields.routeToScene = [];
    updateFields.routeToHospital = [];
    updateFields.etaSeconds = null;
  }
  if (nextStatus === INCIDENT_STATES.RESOLVED || nextStatus === INCIDENT_STATES.CANCELLED) {
    updateFields.etaSeconds = 0;
  }

  const updated = await Incident.findOneAndUpdate(
    { _id: incidentId, status: incident.status },
    {
      $set: updateFields,
      $push: {
        timeline: {
          status: nextStatus,
          note: note || `Status updated to ${nextStatus}`,
          actorId: actor?._id || null,
          timestamp: new Date(),
        },
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new AppError(
      409,
      "CONCURRENT_STATUS_CHANGE",
      "Incident status changed concurrently; please refresh and retry"
    );
  }

  if (shouldFreeAmbulance && incident.assignedAmbulanceId) {
    await Ambulance.findByIdAndUpdate(incident.assignedAmbulanceId, {
      $set: { status: "AVAILABLE", activeIncidentId: null },
    });
  }

  return populateIncident(Incident.findById(updated._id));
}
