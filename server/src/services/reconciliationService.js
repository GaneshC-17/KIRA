import { env } from "../config/env.js";
import { Ambulance } from "../models/Ambulance.js";
import { Incident } from "../models/Incident.js";
import { findNearestHospitals } from "./dispatchService.js";
import { getRoute } from "./routeService.js";
import { INCIDENT_STATES, isTerminalStatus } from "./incidentFsm.js";
import { metrics } from "./metricsService.js";

let sweeperTimer = null;
let isSweeping = false;

/**
 * Self-healing reconciliation pass for crash windows:
 *  1) Releases BUSY ambulances whose activeIncidentId is missing or terminal.
 *  2) Backfills routes for DISPATCHED incidents missing routeToScene/routeToHospital.
 */
export async function runReconciliationPass() {
  let releasedAmbulances = 0;
  let repairedIncidents = 0;

  // 1. Recover stuck BUSY ambulances
  const busyAmbulances = await Ambulance.find({ status: "BUSY" });
  for (const amb of busyAmbulances) {
    let shouldRelease = false;
    if (!amb.activeIncidentId) {
      // Allow a brief grace window (15s) for an in-flight acceptIncident request
      const ageMs = Date.now() - new Date(amb.updatedAt).getTime();
      if (ageMs > 15000) shouldRelease = true;
    } else {
      const inc = await Incident.findById(amb.activeIncidentId).select("status");
      if (!inc || isTerminalStatus(inc.status)) {
        shouldRelease = true;
      }
    }

    if (shouldRelease) {
      await Ambulance.findByIdAndUpdate(amb._id, {
        $set: { status: "AVAILABLE", activeIncidentId: null },
      });
      releasedAmbulances += 1;
      metrics.inc("reconciliationRepairs");
    }
  }

  // 2. Repair DISPATCHED incidents missing routes
  const missingRouteIncidents = await Incident.find({
    status: { $in: [INCIDENT_STATES.DISPATCHED, INCIDENT_STATES.EN_ROUTE_TO_SCENE] },
    assignedAmbulanceId: { $ne: null },
    $or: [{ routeToScene: { $size: 0 } }, { routeToHospital: { $size: 0 } }],
  });

  for (const inc of missingRouteIncidents) {
    const amb = await Ambulance.findById(inc.assignedAmbulanceId);
    if (!amb) continue;

    const nearestHospitals = await findNearestHospitals(inc.location.coordinates, 1);
    const nearestHospital = nearestHospitals[0] || null;

    const [sceneRoute, hospitalRoute] = await Promise.all([
      getRoute(amb.location.coordinates, inc.location.coordinates),
      nearestHospital
        ? getRoute(inc.location.coordinates, nearestHospital.location.coordinates)
        : Promise.resolve({ points: [], durationSeconds: 0 }),
    ]);

    await Incident.findByIdAndUpdate(inc._id, {
      $set: {
        targetHospitalId: nearestHospital?._id || inc.targetHospitalId,
        routeToScene: sceneRoute.points,
        routeToHospital: hospitalRoute.points,
        etaSeconds: sceneRoute.durationSeconds,
      },
    });
    repairedIncidents += 1;
    metrics.inc("reconciliationRepairs");
  }

  return { releasedAmbulances, repairedIncidents };
}

export function startReconciliationSweeper(intervalMs = 30000) {
  if (sweeperTimer || env.NODE_ENV === "test") return;
  sweeperTimer = setInterval(async () => {
    if (isSweeping) return;
    isSweeping = true;
    try {
      await runReconciliationPass();
    } catch (err) {
      console.error("[RECONCILIATION] Sweeper error:", err.message);
    } finally {
      isSweeping = false;
    }
  }, intervalMs);
  sweeperTimer.unref?.();
}

export function stopReconciliationSweeper() {
  if (sweeperTimer) {
    clearInterval(sweeperTimer);
    sweeperTimer = null;
  }
}
