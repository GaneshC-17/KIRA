const EARTH_RADIUS_METERS = 6371000;

const toRadians = (deg) => (deg * Math.PI) / 180;

/**
 * Validate a GeoJSON [longitude, latitude] coordinate pair.
 */
export function isValidLngLat(coords) {
  if (!Array.isArray(coords) || coords.length !== 2) return false;
  const [lng, lat] = coords;
  return (
    typeof lng === "number" &&
    typeof lat === "number" &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

/**
 * Build a GeoJSON Point object in strict [longitude, latitude] order.
 */
export function toGeoJsonPoint(lng, lat) {
  return {
    type: "Point",
    coordinates: [lng, lat],
  };
}

/**
 * Great-circle distance in meters between two [lng, lat] points.
 */
export function haversineMeters([lng1, lat1], [lng2, lat2]) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Return steps + 1 evenly interpolated [lng, lat] points inclusive of endpoints.
 */
export function interpolatePoints([lng1, lat1], [lng2, lat2], steps = 25) {
  const safeSteps = Math.max(1, steps);
  const points = [];
  for (let i = 0; i <= safeSteps; i++) {
    const t = i / safeSteps;
    points.push([
      Number((lng1 + (lng2 - lng1) * t).toFixed(6)),
      Number((lat1 + (lat2 - lat1) * t).toFixed(6)),
    ]);
  }
  return points;
}

/**
 * Shortest distance in meters from point P to segment AB using a local
 * equirectangular projection (accurate for city-scale distances).
 */
function pointToSegmentMeters([pLng, pLat], [aLng, aLat], [bLng, bLat]) {
  const cosLat = Math.cos(toRadians(pLat));
  const mPerDegLat = (Math.PI / 180) * EARTH_RADIUS_METERS;
  const mPerDegLng = mPerDegLat * cosLat;

  const ax = (aLng - pLng) * mPerDegLng;
  const ay = (aLat - pLat) * mPerDegLat;
  const bx = (bLng - pLng) * mPerDegLng;
  const by = (bLat - pLat) * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return Math.hypot(ax, ay);
  }

  let t = -(ax * dx + ay * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));

  const closestX = ax + t * dx;
  const closestY = ay + t * dy;
  return Math.hypot(closestX, closestY);
}

/**
 * Minimum distance in meters from a [lng, lat] point to a polyline of [lng, lat] points.
 */
export function pointToPolylineMeters(point, routePoints) {
  if (!Array.isArray(routePoints) || routePoints.length === 0) {
    return Infinity;
  }
  if (routePoints.length === 1) {
    return haversineMeters(point, routePoints[0]);
  }

  let minDist = Infinity;
  for (let i = 0; i < routePoints.length - 1; i++) {
    const dist = pointToSegmentMeters(point, routePoints[i], routePoints[i + 1]);
    if (dist < minDist) minDist = dist;
  }
  return minDist;
}

/**
 * Estimate travel duration in seconds given distance in meters and speed in km/h.
 */
export function estimateDurationSeconds(distanceMeters, speedKmh = 35) {
  const metersPerSecond = (speedKmh * 1000) / 3600;
  return Math.max(10, Math.round(distanceMeters / metersPerSecond));
}
