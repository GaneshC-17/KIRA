// Bengaluru (MG Road) default fallback center in strict GeoJSON [lng, lat] order
export const DEFAULT_CENTER_GEOJSON = [77.5946, 12.9716];

/**
 * Convert GeoJSON [longitude, latitude] -> Leaflet [latitude, longitude].
 */
export function toLeaflet(coords) {
  if (!Array.isArray(coords) || coords.length !== 2) {
    return [DEFAULT_CENTER_GEOJSON[1], DEFAULT_CENTER_GEOJSON[0]];
  }
  const [lng, lat] = coords;
  return [lat, lng];
}

/**
 * Convert Leaflet (latitude, longitude) -> GeoJSON [longitude, latitude].
 */
export function toGeoJson(lat, lng) {
  return [Number(lng), Number(lat)];
}

export function formatDistance(meters) {
  if (meters === null || meters === undefined || Number.isNaN(meters)) return "—";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatEta(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return "—";
  const safe = Math.max(0, Math.round(seconds));
  if (safe === 0) return "Arrived";
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

// Matches server/src/utils/gridCell.js (~165m x 165m grid squares)
export const CELL_SIZE_DEG = 0.0015;

export function coordToCellId([lng, lat]) {
  const latIdx = Math.floor(lat / CELL_SIZE_DEG);
  const lngIdx = Math.floor(lng / CELL_SIZE_DEG);
  return `cell:${latIdx}_${lngIdx}`;
}

export function extractErrorMessage(err, fallback = "Something went wrong") {
  return err?.response?.data?.error?.message || err?.message || fallback;
}
