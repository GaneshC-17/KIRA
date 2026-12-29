import { AppError } from "../utils/AppError.js";

export const INCIDENT_STATES = Object.freeze({
  ACTIVE: "ACTIVE",
  DISPATCHED: "DISPATCHED",
  EN_ROUTE_TO_SCENE: "EN_ROUTE_TO_SCENE",
  PATIENT_PICKED_UP: "PATIENT_PICKED_UP",
  EN_ROUTE_TO_HOSPITAL: "EN_ROUTE_TO_HOSPITAL",
  RESOLVED: "RESOLVED",
  CANCELLED: "CANCELLED",
});

export const ALLOWED_TRANSITIONS = Object.freeze({
  ACTIVE: [INCIDENT_STATES.DISPATCHED, INCIDENT_STATES.CANCELLED],
  DISPATCHED: [
    INCIDENT_STATES.EN_ROUTE_TO_SCENE,
    INCIDENT_STATES.ACTIVE,
    INCIDENT_STATES.CANCELLED,
  ],
  EN_ROUTE_TO_SCENE: [INCIDENT_STATES.PATIENT_PICKED_UP, INCIDENT_STATES.ACTIVE],
  PATIENT_PICKED_UP: [INCIDENT_STATES.EN_ROUTE_TO_HOSPITAL],
  EN_ROUTE_TO_HOSPITAL: [INCIDENT_STATES.RESOLVED],
  RESOLVED: [],
  CANCELLED: [],
});

export function canTransition(fromStatus, toStatus) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  if (!Array.isArray(allowed)) return false;
  return allowed.includes(toStatus);
}

export function assertTransition(fromStatus, toStatus) {
  if (!canTransition(fromStatus, toStatus)) {
    throw new AppError(
      409,
      "INVALID_TRANSITION",
      `Invalid incident status transition: ${fromStatus} -> ${toStatus}`,
      { fromStatus, toStatus, allowedNext: ALLOWED_TRANSITIONS[fromStatus] || [] }
    );
  }
}

export function isTerminalStatus(status) {
  return status === INCIDENT_STATES.RESOLVED || status === INCIDENT_STATES.CANCELLED;
}
