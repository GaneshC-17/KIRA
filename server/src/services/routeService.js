import { env } from "../config/env.js";
import { metrics } from "./metricsService.js";
import { estimateDurationSeconds, haversineMeters, interpolatePoints } from "../utils/geoUtils.js";

function buildFallbackRoute(from, to) {
  metrics.inc("osrmFallbacks");
  const points = interpolatePoints(from, to, 25);
  const distanceMeters = Math.round(haversineMeters(from, to));
  const durationSeconds = estimateDurationSeconds(distanceMeters, 35);
  return {
    points,
    distanceMeters,
    durationSeconds,
    source: "fallback",
  };
}

/**
 * Fetch driving route from OSRM public API in [lng, lat] order,
 * falling back deterministically to linear interpolation on timeout/error.
 */
export async function getRoute([fromLng, fromLat], [toLng, toLat]) {
  metrics.inc("osrmCalls");
  if (env.NODE_ENV === "test") {
    return buildFallbackRoute([fromLng, fromLat], [toLng, toLat]);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);

  try {
    const url = `${env.OSRM_BASE_URL}/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;
    const response = await fetch(url, { signal: controller.signal });

    if (!response.ok) {
      return buildFallbackRoute([fromLng, fromLat], [toLng, toLat]);
    }

    const data = await response.json();
    const route = data?.routes?.[0];
    const coords = route?.geometry?.coordinates;

    if (!Array.isArray(coords) || coords.length < 2) {
      return buildFallbackRoute([fromLng, fromLat], [toLng, toLat]);
    }

    return {
      points: coords,
      distanceMeters: Math.round(
        route.distance ?? haversineMeters([fromLng, fromLat], [toLng, toLat])
      ),
      durationSeconds: Math.round(
        route.duration ?? estimateDurationSeconds(route.distance ?? 1000)
      ),
      source: "osrm",
    };
  } catch {
    return buildFallbackRoute([fromLng, fromLat], [toLng, toLat]);
  } finally {
    clearTimeout(timeout);
  }
}
