import { describe, expect, it } from "vitest";
import {
  filterCommutersNearPoint,
  filterCommutersNearRoute,
} from "../src/services/corridorService.js";
import { haversineMeters, toGeoJsonPoint } from "../src/utils/geoUtils.js";

describe("Corridor geofence accuracy", () => {
  const mgRoad = [77.5946, 12.9716];

  it("computes haversine distance accurately", () => {
    expect(haversineMeters(mgRoad, mgRoad)).toBeCloseTo(0, 5);
    const fiveKmEast = haversineMeters(mgRoad, [77.64, 12.9716]);
    expect(fiveKmEast).toBeGreaterThan(4800);
    expect(fiveKmEast).toBeLessThan(5100);
  });

  it("alerts commuters inside radius and excludes distant commuters", () => {
    const commuters = [
      { socketId: "sock-near", location: toGeoJsonPoint(77.596, 12.973) }, // ~218m
      { socketId: "sock-far", location: toGeoJsonPoint(77.64, 12.9716) }, // ~4.9km
    ];

    const { inside, outside } = filterCommutersNearPoint(commuters, mgRoad, 600);

    expect(inside.map((c) => c.socketId)).toEqual(["sock-near"]);
    expect(outside.map((c) => c.socketId)).toEqual(["sock-far"]);
    expect(inside[0].distanceMeters).toBeLessThan(600);
    expect(outside[0].distanceMeters).toBeGreaterThan(4000);
  });

  it("alerts commuters perpendicular to route polyline and excludes distant ones", () => {
    const route = [
      [77.58, 12.97],
      [77.62, 12.97],
    ];

    const commuters = [
      // ~200m north of midpoint
      { socketId: "sock-route-near", location: toGeoJsonPoint(77.6, 12.9718) },
      // ~2km north of midpoint
      { socketId: "sock-route-far", location: toGeoJsonPoint(77.6, 12.988) },
    ];

    const { inside, outside } = filterCommutersNearRoute(commuters, route, 600);

    expect(inside.map((c) => c.socketId)).toEqual(["sock-route-near"]);
    expect(outside.map((c) => c.socketId)).toEqual(["sock-route-far"]);
  });
});
