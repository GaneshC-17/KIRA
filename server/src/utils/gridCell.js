// ~165m x 165m grid squares near Bengaluru (lat ~12.97°).
// Using integer bucket indices avoids floating-point key drift and makes O(cells) lookups fast.
export const CELL_SIZE_DEG = 0.0015;
const METERS_PER_DEG_LAT = 111320;
const CELL_ID_RE = /^cell:-?\d+_-?\d+$/;

export function isValidCellId(cellId) {
  return typeof cellId === "string" && CELL_ID_RE.test(cellId);
}

/**
 * Map a GeoJSON [lng, lat] point to its deterministic grid cell room ID.
 */
export function coordToCellId([lng, lat]) {
  const latIdx = Math.floor(lat / CELL_SIZE_DEG);
  const lngIdx = Math.floor(lng / CELL_SIZE_DEG);
  return `cell:${latIdx}_${lngIdx}`;
}

/**
 * Return the approximate center [lng, lat] of a grid cell ID.
 */
export function cellIdToCenter(cellId) {
  if (!isValidCellId(cellId)) return null;
  const [latIdx, lngIdx] = cellId.slice(5).split("_").map(Number);
  return [
    Number(((lngIdx + 0.5) * CELL_SIZE_DEG).toFixed(6)),
    Number(((latIdx + 0.5) * CELL_SIZE_DEG).toFixed(6)),
  ];
}

/**
 * Return all unique grid cell IDs covering a circle of radiusMeters around [lng, lat].
 * Scales with O(radius^2 / cellArea), NOT O(users).
 */
export function getCellsAroundPoint([lng, lat], radiusMeters = 600) {
  const latSpan = radiusMeters / METERS_PER_DEG_LAT;
  const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  const lngSpan = radiusMeters / (METERS_PER_DEG_LAT * cosLat);

  const minLatIdx = Math.floor((lat - latSpan) / CELL_SIZE_DEG);
  const maxLatIdx = Math.floor((lat + latSpan) / CELL_SIZE_DEG);
  const minLngIdx = Math.floor((lng - lngSpan) / CELL_SIZE_DEG);
  const maxLngIdx = Math.floor((lng + lngSpan) / CELL_SIZE_DEG);

  const cells = [];
  for (let la = minLatIdx; la <= maxLatIdx; la++) {
    for (let lo = minLngIdx; lo <= maxLngIdx; lo++) {
      cells.push(`cell:${la}_${lo}`);
    }
  }
  return cells;
}

/**
 * Return all unique grid cell IDs covering a corridor of width radiusMeters along routePoints.
 * For a 1.2 km forward segment with 600m radius, this returns ~40-90 cells whether
 * 10 people or 1,000,000 people are standing inside the area.
 */
export function getCellsAlongPolyline(routePoints, radiusMeters = 600) {
  if (!Array.isArray(routePoints) || routePoints.length === 0) return [];
  const cellSet = new Set();

  for (const point of routePoints) {
    for (const cellId of getCellsAroundPoint(point, radiusMeters)) {
      cellSet.add(cellId);
    }
  }

  return Array.from(cellSet);
}
