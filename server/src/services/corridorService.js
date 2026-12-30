import { env } from "../config/env.js";
import { CommuterPresence } from "../models/CommuterPresence.js";
import { haversineMeters, pointToPolylineMeters, toGeoJsonPoint } from "../utils/geoUtils.js";
import { getCellsAlongPolyline, getCellsAroundPoint } from "../utils/gridCell.js";
import { metrics } from "./metricsService.js";

// In-memory index of active corridor alerts keyed by cellId (serves edge-cached GET /api/corridors/cell/:cellId)
const activeCellAlerts = new Map();

export function getCorridorStatusForCell(cellId) {
  return activeCellAlerts.get(cellId) || null;
}

/**
 * O(cells) fan-out: broadcast corridor:alert to grid-cell rooms covering the forward corridor,
 * rather than querying/looping over every individual user socket.
 * Whether 10 or 1,000,000 people occupy those cells, work stays strictly O(cells).
 */
export function emitForwardCellAlerts({
  io,
  incidentId,
  routePoints,
  currentIndex = 0,
  lookAheadMeters = 1200,
  radiusMeters = env.CORRIDOR_RADIUS_METERS,
  alertType = "AMBULANCE_APPROACHING",
  message = "Ambulance approaching your lane — please clear path.",
  routeHint = "Move aside safely to keep the emergency corridor open.",
  previouslyAlertedCells = new Set(),
}) {
  const forwardSegment = sliceForwardCorridor(routePoints, currentIndex, lookAheadMeters);
  if (forwardSegment.length === 0) return new Set();

  const targetCells = getCellsAlongPolyline(forwardSegment, radiusMeters);
  const centerPoint = forwardSegment[0];
  const nextCells = new Set(targetCells);
  const idStr = incidentId.toString();

  for (const cellId of nextCells) {
    const payload = {
      incidentId: idStr,
      cellId,
      alertType,
      message,
      distanceMeters: Math.min(radiusMeters, lookAheadMeters),
      location: centerPoint,
      routeHint,
      updatedAt: new Date().toISOString(),
    };
    activeCellAlerts.set(cellId, payload);

    // Only emit when a cell newly enters the active forward corridor
    if (!previouslyAlertedCells.has(cellId)) {
      metrics.inc("corridorAlertsEmitted");
      io?.to(cellId).emit("corridor:alert", payload);
    }
  }

  // Clear cells the ambulance has already passed
  for (const oldCellId of previouslyAlertedCells) {
    if (!nextCells.has(oldCellId)) {
      const current = activeCellAlerts.get(oldCellId);
      if (current?.incidentId === idStr) {
        activeCellAlerts.delete(oldCellId);
      }
      metrics.inc("corridorClearsEmitted");
      io?.to(oldCellId).emit("corridor:clear", {
        incidentId: idStr,
        cellId: oldCellId,
        message: "Corridor cleared. Thank you for making way.",
      });
    }
  }

  return nextCells;
}

/**
 * Emit an initial ACCIDENT_NEARBY alert to the O(cells) grid covering a point.
 */
export function emitPointCellAlerts({
  io,
  incidentId,
  centerPoint,
  radiusMeters = env.CORRIDOR_RADIUS_METERS,
  alertType = "ACCIDENT_NEARBY",
  message = "Accident reported ahead — please slow down or take an alternate route.",
  routeHint = "Keep left lane clear for incoming emergency responders.",
}) {
  const cells = getCellsAroundPoint(centerPoint, radiusMeters);
  const idStr = incidentId.toString();

  for (const cellId of cells) {
    const payload = {
      incidentId: idStr,
      cellId,
      alertType,
      message,
      distanceMeters: radiusMeters,
      location: centerPoint,
      routeHint,
      updatedAt: new Date().toISOString(),
    };
    activeCellAlerts.set(cellId, payload);
    metrics.inc("corridorAlertsEmitted");
    io?.to(cellId).emit("corridor:alert", payload);
  }

  return new Set(cells);
}

/**
 * Clear all grid-cell alerts owned by a given incident.
 */
export function clearIncidentCells(incidentId, io = null, cellSet = null) {
  const idStr = incidentId.toString();
  const candidates = cellSet ? Array.from(cellSet) : Array.from(activeCellAlerts.keys());

  for (const cellId of candidates) {
    const entry = activeCellAlerts.get(cellId);
    if (entry && entry.incidentId !== idStr) continue;
    activeCellAlerts.delete(cellId);
    metrics.inc("corridorClearsEmitted");
    io?.to(cellId).emit("corridor:clear", {
      incidentId: idStr,
      cellId,
      message: "Corridor cleared. Thank you for making way.",
    });
  }
}

/**
 * Find active commuter presences within radiusMeters of a [lng, lat] point using MongoDB $near.
 */
export async function findCommutersInRadius([lng, lat], radiusMeters = env.CORRIDOR_RADIUS_METERS) {
  return CommuterPresence.find({
    location: {
      $near: {
        $geometry: toGeoJsonPoint(lng, lat),
        $maxDistance: radiusMeters,
      },
    },
  })
    .select("socketId userId location")
    .lean();
}

/**
 * Pure helper: partition commuters into { inside, outside } relative to a [lng, lat] point.
 */
export function filterCommutersNearPoint(commuters, targetPoint, radiusMeters) {
  const inside = [];
  const outside = [];

  for (const commuter of commuters) {
    const coords = commuter?.location?.coordinates;
    if (!Array.isArray(coords) || coords.length !== 2) continue;

    const distanceMeters = Math.round(haversineMeters(coords, targetPoint));
    if (distanceMeters <= radiusMeters) {
      inside.push({ ...commuter, distanceMeters });
    } else {
      outside.push({ ...commuter, distanceMeters });
    }
  }

  return { inside, outside };
}

/**
 * Pure helper: partition commuters into { inside, outside } relative to a [lng, lat] route polyline.
 */
export function filterCommutersNearRoute(commuters, routePoints, radiusMeters) {
  const inside = [];
  const outside = [];

  for (const commuter of commuters) {
    const coords = commuter?.location?.coordinates;
    if (!Array.isArray(coords) || coords.length !== 2) continue;

    const distanceMeters = Math.round(pointToPolylineMeters(coords, routePoints));
    if (distanceMeters <= radiusMeters) {
      inside.push({ ...commuter, distanceMeters });
    } else {
      outside.push({ ...commuter, distanceMeters });
    }
  }

  return { inside, outside };
}

const ALERT_DISTANCE_DELTA_METERS = 100;

/**
 * Emit geofenced corridor alerts ONLY to commuter sockets inside radiusMeters,
 * deduplicating repeat ticks unless the driver newly entered, alertType changed,
 * or distance shifted by >= ALERT_DISTANCE_DELTA_METERS.
 * Emits corridor:clear immediately when a socket exits the corridor.
 */
export async function emitCorridorAlerts({
  io,
  incidentId,
  centerPoint,
  radiusMeters = env.CORRIDOR_RADIUS_METERS,
  alertType,
  message,
  routeHint = "Consider an alternate route or clear the lane.",
  previouslyAlertedSockets = new Map(),
}) {
  const prevMap =
    previouslyAlertedSockets instanceof Map
      ? previouslyAlertedSockets
      : new Map(
          Array.from(previouslyAlertedSockets, (sid) => [
            sid,
            { distanceMeters: Infinity, alertType: null },
          ])
        );

  const nearby = await findCommutersInRadius(centerPoint, radiusMeters);
  const { inside } = filterCommutersNearPoint(nearby, centerPoint, radiusMeters);

  const currentlyAlerted = new Map();

  for (const commuter of inside) {
    const prev = prevMap.get(commuter.socketId);
    const shouldEmit =
      !prev ||
      prev.alertType !== alertType ||
      Math.abs(prev.distanceMeters - commuter.distanceMeters) >= ALERT_DISTANCE_DELTA_METERS;

    currentlyAlerted.set(commuter.socketId, {
      distanceMeters: commuter.distanceMeters,
      alertType,
    });

    if (shouldEmit) {
      metrics.inc("corridorAlertsEmitted");
      io?.to(commuter.socketId).emit("corridor:alert", {
        incidentId: incidentId.toString(),
        alertType,
        message,
        distanceMeters: commuter.distanceMeters,
        location: centerPoint,
        routeHint,
      });
    }
  }

  for (const oldSocketId of prevMap.keys()) {
    if (!currentlyAlerted.has(oldSocketId)) {
      metrics.inc("corridorClearsEmitted");
      io?.to(oldSocketId).emit("corridor:clear", {
        incidentId: incidentId.toString(),
        message: "Corridor cleared. Thank you for making way.",
      });
    }
  }

  return currentlyAlerted;
}

/**
 * Pure helper: slice the next lookAheadMeters of a route starting from currentIndex.
 * Used for directional forward-corridor alerting (warns traffic AHEAD, not behind).
 */
export function sliceForwardCorridor(routePoints, currentIndex = 0, lookAheadMeters = 1200) {
  if (!Array.isArray(routePoints) || routePoints.length === 0) return [];
  const startIdx = Math.max(0, Math.min(currentIndex, routePoints.length - 1));
  const slice = [routePoints[startIdx]];
  let accumulated = 0;

  for (let i = startIdx + 1; i < routePoints.length; i++) {
    accumulated += haversineMeters(routePoints[i - 1], routePoints[i]);
    slice.push(routePoints[i]);
    if (accumulated >= lookAheadMeters) break;
  }

  return slice;
}

/**
 * Directional forward-corridor alert emitter: alerts ONLY commuters within radiusMeters
 * of the upcoming route segment ahead of the ambulance, deduplicated via previouslyAlertedSockets.
 */
export async function emitForwardCorridorAlerts({
  io,
  incidentId,
  routePoints,
  currentIndex,
  lookAheadMeters = 1200,
  radiusMeters = env.CORRIDOR_RADIUS_METERS,
  alertType = "AMBULANCE_APPROACHING",
  message = "Ambulance approaching your lane — please clear path.",
  routeHint = "Move aside safely to keep the emergency corridor open.",
  previouslyAlertedSockets = new Map(),
}) {
  const forwardSegment = sliceForwardCorridor(routePoints, currentIndex, lookAheadMeters);
  if (forwardSegment.length === 0) return new Map();

  const centerPoint = forwardSegment[0];
  const prevMap = previouslyAlertedSockets instanceof Map ? previouslyAlertedSockets : new Map();

  // Query DB with an expanded radius covering the forward lookahead segment, then filter tightly to polyline
  const candidates = await findCommutersInRadius(centerPoint, lookAheadMeters + radiusMeters);
  const { inside } = filterCommutersNearRoute(candidates, forwardSegment, radiusMeters);

  const currentlyAlerted = new Map();

  for (const commuter of inside) {
    const prev = prevMap.get(commuter.socketId);
    const shouldEmit =
      !prev ||
      prev.alertType !== alertType ||
      Math.abs(prev.distanceMeters - commuter.distanceMeters) >= ALERT_DISTANCE_DELTA_METERS;

    currentlyAlerted.set(commuter.socketId, {
      distanceMeters: commuter.distanceMeters,
      alertType,
    });

    if (shouldEmit) {
      metrics.inc("corridorAlertsEmitted");
      io?.to(commuter.socketId).emit("corridor:alert", {
        incidentId: incidentId.toString(),
        alertType,
        message,
        distanceMeters: commuter.distanceMeters,
        location: centerPoint,
        routeHint,
      });
    }
  }

  for (const oldSocketId of prevMap.keys()) {
    if (!currentlyAlerted.has(oldSocketId)) {
      metrics.inc("corridorClearsEmitted");
      io?.to(oldSocketId).emit("corridor:clear", {
        incidentId: incidentId.toString(),
        message: "Corridor cleared. Thank you for making way.",
      });
    }
  }

  return currentlyAlerted;
}
