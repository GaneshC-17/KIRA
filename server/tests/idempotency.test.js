import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { Incident } from "../src/models/Incident.js";
import { clearTestDB, createAuthAgent, setupTestDB, teardownTestDB } from "./setup.js";

describe("SOS creation idempotency", () => {
  const app = createApp();

  beforeAll(async () => {
    await setupTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
  });

  afterAll(async () => {
    await teardownTestDB();
  });

  it("replays the existing incident for sequential duplicate Idempotency-Key", async () => {
    const { agent } = await createAuthAgent(app, {
      name: "Victim User",
      email: "victim@idemp.local",
      role: "victim",
    });

    const key = "sos-test-key-0001";
    const payload = { lng: 77.5946, lat: 12.9716, severity: "HIGH" };

    const first = await agent.post("/api/incidents").set("Idempotency-Key", key).send(payload);
    const second = await agent.post("/api/incidents").set("Idempotency-Key", key).send(payload);

    expect(first.status).toBe(201);
    expect(first.body.data.replayed).toBe(false);

    expect(second.status).toBe(200);
    expect(second.body.data.replayed).toBe(true);
    expect(second.body.data.incident._id).toBe(first.body.data.incident._id);

    const count = await Incident.countDocuments({ idempotencyKey: key });
    expect(count).toBe(1);
  });

  it("creates exactly 1 incident across 5 parallel requests with same Idempotency-Key", async () => {
    const { agent } = await createAuthAgent(app, {
      name: "Victim Race",
      email: "race@idemp.local",
      role: "victim",
    });

    const key = "sos-race-key-0002";
    const payload = { lng: 77.601, lat: 12.975, severity: "CRITICAL" };

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        agent.post("/api/incidents").set("Idempotency-Key", key).send(payload)
      )
    );

    const serverErrors = results.filter((r) => r.status >= 500);
    expect(serverErrors).toHaveLength(0);

    const uniqueIds = new Set(results.map((r) => r.body.data.incident._id));
    expect(uniqueIds.size).toBe(1);

    const count = await Incident.countDocuments({ idempotencyKey: key });
    expect(count).toBe(1);
  });

  it("rejects POST /api/incidents without Idempotency-Key header with 400", async () => {
    const { agent } = await createAuthAgent(app, {
      name: "No Key Victim",
      email: "nokey@idemp.local",
      role: "victim",
    });

    const res = await agent.post("/api/incidents").send({ lng: 77.5946, lat: 12.9716 });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("MISSING_IDEMPOTENCY_KEY");
  });
});
