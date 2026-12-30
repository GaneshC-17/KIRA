import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { Ambulance } from "../src/models/Ambulance.js";
import { Hospital } from "../src/models/Hospital.js";
import { Incident } from "../src/models/Incident.js";
import { NotificationLog } from "../src/models/NotificationLog.js";
import { OutboxEvent } from "../src/models/OutboxEvent.js";
import { sliceForwardCorridor } from "../src/services/corridorService.js";
import { metrics } from "../src/services/metricsService.js";
import { enqueueOutboxEvent, processPendingOutboxBatch } from "../src/services/outboxWorker.js";
import { runReconciliationPass } from "../src/services/reconciliationService.js";
import { toGeoJsonPoint } from "../src/utils/geoUtils.js";
import { clearTestDB, createAuthAgent, setupTestDB, teardownTestDB } from "./setup.js";

describe("v2 Production Architecture (Tier A)", () => {
  const app = createApp();

  beforeAll(async () => {
    await setupTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
    metrics.reset();
  });

  afterAll(async () => {
    await teardownTestDB();
  });

  it("slices a forward directional corridor segment matching lookAheadMeters", () => {
    // Eastward route along lat 12.97 (~1.1 km per 0.01 lng)
    const route = [
      [77.58, 12.97],
      [77.59, 12.97],
      [77.6, 12.97],
      [77.61, 12.97],
      [77.62, 12.97],
    ];

    const forward = sliceForwardCorridor(route, 1, 1200);
    // Starting at index 1 (77.59), must NOT include index 0 (77.58 behind ambulance)
    expect(forward[0]).toEqual([77.59, 12.97]);
    expect(forward.some((p) => p[0] === 77.58)).toBe(false);
    expect(forward.length).toBeGreaterThanOrEqual(2);
    expect(forward.length).toBeLessThan(route.length);
  });

  it("retries failed outbox events with backoff and moves to DEAD_LETTER after maxAttempts", async () => {
    const { user } = await createAuthAgent(app, {
      name: "Outbox Victim",
      email: "victim@outbox.local",
      role: "victim",
    });

    const inc = await Incident.create({
      reportedBy: user._id,
      location: toGeoJsonPoint(77.5946, 12.9716),
      status: "ACTIVE",
      idempotencyKey: "outbox-inc-0001",
      trackingToken: "tok_outbox_0001",
    });

    const ev = await enqueueOutboxEvent({
      incidentId: inc._id,
      channel: "FAMILY_SMS",
      recipient: "+91-9000000000",
      payload: { msg: "test" },
      idempotencyKey: "outbox-ev-0001",
      maxAttempts: 2,
    });

    const alwaysFail = async () => {
      throw new Error("Simulated provider timeout");
    };

    // Attempt 1 -> PENDING (retried with backoff)
    const r1 = await processPendingOutboxBatch({ deliverFn: alwaysFail });
    expect(r1.retried).toBe(1);
    const after1 = await OutboxEvent.findById(ev._id);
    expect(after1.status).toBe("PENDING");
    expect(after1.attempts).toBe(1);

    // Fast-forward nextAttemptAt for Attempt 2 -> DEAD_LETTER
    await OutboxEvent.findByIdAndUpdate(ev._id, {
      $set: { nextAttemptAt: new Date(Date.now() - 1000) },
    });
    const r2 = await processPendingOutboxBatch({ deliverFn: alwaysFail });
    expect(r2.deadLettered).toBe(1);

    const after2 = await OutboxEvent.findById(ev._id);
    expect(after2.status).toBe("DEAD_LETTER");
    expect(after2.lastError).toContain("Simulated provider timeout");

    const failedLog = await NotificationLog.findOne({ incidentId: inc._id });
    expect(failedLog.status).toBe("FAILED");
  });

  it("reconciles stuck BUSY ambulances and backfills missing incident routes", async () => {
    await Hospital.create({
      name: "Reconcile Hospital",
      address: "Bengaluru",
      availableBeds: 5,
      location: toGeoJsonPoint(77.5738, 12.9634),
    });

    const { user: victim } = await createAuthAgent(app, {
      name: "Victim",
      email: "victim@recon.local",
      role: "victim",
    });
    const { user: responder } = await createAuthAgent(app, {
      name: "Responder",
      email: "responder@recon.local",
      role: "responder",
    });

    // Simulate crash leaving a DISPATCHED incident with empty routes
    const amb = await Ambulance.create({
      code: "AMB-REC-1",
      responderId: responder._id,
      status: "BUSY",
      location: toGeoJsonPoint(77.5946, 12.9716),
    });

    const inc = await Incident.create({
      reportedBy: victim._id,
      location: toGeoJsonPoint(77.601, 12.975),
      status: "DISPATCHED",
      assignedAmbulanceId: amb._id,
      idempotencyKey: "recon-inc-0001",
      trackingToken: "tok_recon_0001",
      routeToScene: [],
      routeToHospital: [],
    });

    amb.activeIncidentId = inc._id;
    await amb.save();

    const result = await runReconciliationPass();
    expect(result.repairedIncidents).toBe(1);

    const repaired = await Incident.findById(inc._id);
    expect(repaired.routeToScene.length).toBeGreaterThan(1);
    expect(repaired.routeToHospital.length).toBeGreaterThan(1);
  });

  it("exposes X-Request-Id and /api/metrics with domain SLO counters and outbox counts", async () => {
    const res = await request(app).get("/api/metrics");
    expect(res.status).toBe(200);
    expect(res.headers["x-request-id"]).toBeTruthy();
    expect(res.body.data.dispatch).toBeDefined();
    expect(res.body.data.routing).toBeDefined();
    expect(res.body.data.outbox).toEqual({
      pending: 0,
      processing: 0,
      completed: 0,
      deadLetter: 0,
    });
  });

  it("blocks IDOR access to unrelated victim and commuter notification logs", async () => {
    const { agent: victimA } = await createAuthAgent(app, {
      name: "Victim A",
      email: "victima@idor.local",
      role: "victim",
      emergencyContacts: [{ name: "Mom", phone: "+91-9999999999", relation: "Mother" }],
    });
    const { agent: commuter } = await createAuthAgent(app, {
      name: "Random Commuter",
      email: "commuter@idor.local",
      role: "commuter",
    });

    const created = await victimA
      .post("/api/incidents")
      .set("Idempotency-Key", "idor-test-0001")
      .send({ lng: 77.5946, lat: 12.9716 });
    const incId = created.body.data.incident._id;

    // Public registration must block responder self-assignment
    const badReg = await request(app).post("/api/auth/register").send({
      name: "Fake Responder",
      email: "fake@resp.local",
      password: "Password@123",
      role: "responder",
    });
    expect(badReg.status).toBe(400);

    // Commuter cannot read victim's incident detail or notification logs
    const resDetail = await commuter.get(`/api/incidents/${incId}`);
    const resLogs = await commuter.get(`/api/incidents/${incId}/notifications`);
    expect(resDetail.status).toBe(403);
    expect(resLogs.status).toBe(403);
  });
});
