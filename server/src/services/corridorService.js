import { env } from "../config/env.js";
import { CommuterPresence } from "../models/CommuterPresence.js";
import { haversineMeters, pointToPolylineMeters, toGeoJsonPoint } from "../utils/geoUtils.js";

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

/**
 * Emit geofenced corridor alerts ONLY to commuter sockets inside radiusMeters,
 * and emit corridor:clear to sockets that exited the corridor.
 */
export async function emitCorridorAlerts({
  io,
  incidentId,
  centerPoint,
  radiusMeters = env.CORRIDOR_RADIUS_METERS,
  alertType,
  message,
  routeHint = "Consider an alternate route or clear the lane.",
  previouslyAlertedSockets = new Set(),
}) {
  const nearby = await findCommutersInRadius(centerPoint, radiusMeters);
  const { inside } = filterCommutersNearPoint(nearby, centerPoint, radiusMeters);

  const currentlyAlerted = new Set();

  for (const commuter of inside) {
    currentlyAlerted.add(commuter.socketId);
    io?.to(commuter.socketId).emit("corridor:alert", {
      incidentId: incidentId.toString(),
      alertType,
      message,
      distanceMeters: commuter.distanceMeters,
      location: centerPoint,
      routeHint,
    });
  }

  for (const oldSocketId of previouslyAlertedSockets) {
    if (!currentlyAlerted.has(oldSocketId)) {
      io?.to(oldSocketId).emit("corridor:clear", {
        incidentId: incidentId.toString(),
        message: "Corridor cleared. Thank you for making way.",
      });
    }
  }

  return currentlyAlerted;
}
