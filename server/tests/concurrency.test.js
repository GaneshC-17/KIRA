import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { Ambulance } from "../src/models/Ambulance.js";
import { Hospital } from "../src/models/Hospital.js";
import { Incident } from "../src/models/Incident.js";
import { toGeoJsonPoint } from "../src/utils/geoUtils.js";
import { clearTestDB, createAuthAgent, setupTestDB, teardownTestDB } from "./setup.js";

describe("Atomic dispatch concurrency safety", () => {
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

  it("allows exactly 1 of 20 simultaneous ambulance accept requests to win", async () => {
    await Hospital.create({
      name: "Test General Hospital",
      address: "MG Road, Bengaluru",
      availableBeds: 10,
      location: toGeoJsonPoint(77.5738, 12.9634),
    });

    const { agent: victimAgent } = await createAuthAgent(app, {
      name: "Victim One",
      email: "victim@test.local",
      role: "victim",
      emergencyContacts: [{ name: "Family Member", phone: "+91-9000000001", relation: "Sister" }],
    });

    const createRes = await victimAgent
      .post("/api/incidents")
      .set("Idempotency-Key", "concurrency-sos-0001")
      .send({ lng: 77.5946, lat: 12.9716, severity: "CRITICAL" });

    expect(createRes.status).toBe(201);
    const incidentId = createRes.body.data.incident._id;

    // Create 20 independent responders, each with an AVAILABLE ambulance
    const responders = await Promise.all(
      Array.from({ length: 20 }, async (_, idx) => {
        const { agent, user } = await createAuthAgent(app, {
          name: `Responder ${idx + 1}`,
          email: `responder${idx + 1}@test.local`,
          role: "responder",
        });

        const ambulance = await Ambulance.create({
          code: `AMB-TEST-${String(idx + 1).padStart(3, "0")}`,
          responderId: user._id,
          status: "AVAILABLE",
          location: toGeoJsonPoint(77.59 + idx * 0.0005, 12.97 + idx * 0.0003),
        });

        return { agent, user, ambulance };
      })
    );

    // Fire 20 simultaneous accept calls for the exact same incident
    const responses = await Promise.all(
      responders.map(({ agent, ambulance }) =>
        agent
          .post(`/api/incidents/${incidentId}/accept`)
          .send({ ambulanceId: ambulance._id.toString() })
      )
    );

    const winners = responses.filter((r) => r.status === 200);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(winners).toHaveLength(1);
    expect(conflicts).toHaveLength(19);

    const updatedIncident = await Incident.findById(incidentId);
    expect(updatedIncident.status).toBe("DISPATCHED");
    expect(updatedIncident.assignedAmbulanceId).toBeTruthy();

    const busyAmbulances = await Ambulance.find({ status: "BUSY" });
    const availableAmbulances = await Ambulance.find({ status: "AVAILABLE" });

    expect(busyAmbulances).toHaveLength(1);
    expect(availableAmbulances).toHaveLength(19);
    expect(busyAmbulances[0]._id.toString()).toBe(updatedIncident.assignedAmbulanceId.toString());
  });
});
