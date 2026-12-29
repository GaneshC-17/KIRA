import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { Ambulance } from "../src/models/Ambulance.js";
import { Hospital } from "../src/models/Hospital.js";
import { assertTransition, INCIDENT_STATES } from "../src/services/incidentFsm.js";
import { AppError } from "../src/utils/AppError.js";
import { toGeoJsonPoint } from "../src/utils/geoUtils.js";
import { clearTestDB, createAuthAgent, setupTestDB, teardownTestDB } from "./setup.js";

describe("Incident Finite State Machine (FSM)", () => {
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

  describe("Unit guards", () => {
    it("allows full legal lifecycle chain", () => {
      expect(() =>
        assertTransition(INCIDENT_STATES.ACTIVE, INCIDENT_STATES.DISPATCHED)
      ).not.toThrow();
      expect(() =>
        assertTransition(INCIDENT_STATES.DISPATCHED, INCIDENT_STATES.EN_ROUTE_TO_SCENE)
      ).not.toThrow();
      expect(() =>
        assertTransition(INCIDENT_STATES.EN_ROUTE_TO_SCENE, INCIDENT_STATES.PATIENT_PICKED_UP)
      ).not.toThrow();
      expect(() =>
        assertTransition(INCIDENT_STATES.PATIENT_PICKED_UP, INCIDENT_STATES.EN_ROUTE_TO_HOSPITAL)
      ).not.toThrow();
      expect(() =>
        assertTransition(INCIDENT_STATES.EN_ROUTE_TO_HOSPITAL, INCIDENT_STATES.RESOLVED)
      ).not.toThrow();
    });

    it("rejects illegal jumps with 409 INVALID_TRANSITION", () => {
      const illegalPairs = [
        [INCIDENT_STATES.ACTIVE, INCIDENT_STATES.RESOLVED],
        [INCIDENT_STATES.RESOLVED, INCIDENT_STATES.ACTIVE],
        [INCIDENT_STATES.CANCELLED, INCIDENT_STATES.DISPATCHED],
      ];

      for (const [from, to] of illegalPairs) {
        try {
          assertTransition(from, to);
          expect.unreachable(`Expected ${from} -> ${to} to throw`);
        } catch (err) {
          expect(err).toBeInstanceOf(AppError);
          expect(err.statusCode).toBe(409);
          expect(err.code).toBe("INVALID_TRANSITION");
        }
      }
    });
  });

  describe("HTTP integration", () => {
    it("rejects ACTIVE -> RESOLVED directly and allows full lifecycle freeing ambulance", async () => {
      await Hospital.create({
        name: "FSM Test Hospital",
        address: "Bengaluru",
        availableBeds: 6,
        location: toGeoJsonPoint(77.5738, 12.9634),
      });

      const { agent: victimAgent } = await createAuthAgent(app, {
        name: "FSM Victim",
        email: "victim@fsm.local",
        role: "victim",
      });
      const { agent: responderAgent, user: responderUser } = await createAuthAgent(app, {
        name: "FSM Responder",
        email: "responder@fsm.local",
        role: "responder",
      });

      const ambulance = await Ambulance.create({
        code: "AMB-FSM-001",
        responderId: responderUser._id,
        status: "AVAILABLE",
        location: toGeoJsonPoint(77.5946, 12.9716),
      });

      const createRes = await victimAgent
        .post("/api/incidents")
        .set("Idempotency-Key", "fsm-test-key-0001")
        .send({ lng: 77.5946, lat: 12.9716 });

      const incidentId = createRes.body.data.incident._id;

      // Illegal jump ACTIVE -> RESOLVED by responder
      const illegalRes = await responderAgent
        .patch(`/api/incidents/${incidentId}/status`)
        .send({ status: "RESOLVED" });
      expect(illegalRes.status).toBe(409);
      expect(illegalRes.body.error.code).toBe("INVALID_TRANSITION");

      // Accept -> DISPATCHED
      const acceptRes = await responderAgent
        .post(`/api/incidents/${incidentId}/accept`)
        .send({ ambulanceId: ambulance._id.toString() });
      expect(acceptRes.status).toBe(200);
      expect(acceptRes.body.data.incident.status).toBe("DISPATCHED");

      // Walk full legal lifecycle
      const steps = ["EN_ROUTE_TO_SCENE", "PATIENT_PICKED_UP", "EN_ROUTE_TO_HOSPITAL", "RESOLVED"];

      let lastRes;
      for (const nextStatus of steps) {
        lastRes = await responderAgent
          .patch(`/api/incidents/${incidentId}/status`)
          .send({ status: nextStatus, note: `Transition to ${nextStatus}` });
        expect(lastRes.status).toBe(200);
        expect(lastRes.body.data.incident.status).toBe(nextStatus);
      }

      // Timeline has ACTIVE + DISPATCHED + 4 steps = 6 entries
      expect(lastRes.body.data.incident.timeline).toHaveLength(6);

      // Ambulance should be freed after RESOLVED
      const refreshedAmbulance = await Ambulance.findById(ambulance._id);
      expect(refreshedAmbulance.status).toBe("AVAILABLE");
      expect(refreshedAmbulance.activeIncidentId).toBeNull();
    });
  });
});
