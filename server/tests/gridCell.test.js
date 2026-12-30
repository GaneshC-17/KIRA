import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import {
  cellIdToCenter,
  coordToCellId,
  getCellsAlongPolyline,
  getCellsAroundPoint,
  isValidCellId,
} from "../src/utils/gridCell.js";

describe("O(cells) grid-cell corridor fan-out", () => {
  const app = createApp();

  it("maps nearby coordinates to the same deterministic cell and distant ones apart", () => {
    const c1 = coordToCellId([77.5946, 12.9716]);
    const c2 = coordToCellId([77.5947, 12.9717]);
    const cFar = coordToCellId([77.64, 12.9716]);

    expect(isValidCellId(c1)).toBe(true);
    expect(c1).toBe(c2);
    expect(c1).not.toBe(cFar);

    const center = cellIdToCenter(c1);
    expect(center).toHaveLength(2);
    expect(Math.abs(center[0] - 77.5946)).toBeLessThan(0.002);
    expect(Math.abs(center[1] - 12.9716)).toBeLessThan(0.002);
  });

  it("covers a 600m radius and polyline with a small bounded number of cells", () => {
    const pointCells = getCellsAroundPoint([77.5946, 12.9716], 600);
    expect(pointCells.length).toBeGreaterThan(10);
    expect(pointCells.length).toBeLessThan(200);

    const route = [
      [77.59, 12.97],
      [77.595, 12.97],
      [77.6, 12.97],
    ];
    const corridorCells = getCellsAlongPolyline(route, 300);
    expect(corridorCells.length).toBeGreaterThan(pointCells.length / 2);
    expect(corridorCells.length).toBeLessThan(250);
  });

  it("serves CDN-cacheable GET /api/corridors/cell/:cellId with proper Cache-Control", async () => {
    const cellId = coordToCellId([77.5946, 12.9716]);
    const res = await request(app).get(`/api/corridors/cell/${cellId}`);

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=2, s-maxage=2");
    expect(res.body.data.cellId).toBe(cellId);
    expect(res.body.data.active).toBe(false);

    const bad = await request(app).get("/api/corridors/cell/not-a-cell");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("INVALID_CELL_ID");
  });
});
