import { http } from "./http.js";

export const api = {
  // Auth
  login: (payload) => http.post("/auth/login", payload).then((r) => r.data.data),
  register: (payload) => http.post("/auth/register", payload).then((r) => r.data.data),
  logout: () => http.post("/auth/logout").then((r) => r.data.data),
  me: () => http.get("/auth/me").then((r) => r.data.data),

  // Incidents
  createIncident: (payload, idempotencyKey) =>
    http
      .post("/incidents", payload, {
        headers: { "Idempotency-Key": idempotencyKey },
      })
      .then((r) => r.data.data),
  getActiveIncidents: (params = {}) =>
    http.get("/incidents/active", { params }).then((r) => r.data.data),
  getIncidentById: (id) => http.get(`/incidents/${id}`).then((r) => r.data.data),
  acceptIncident: (id, ambulanceId) =>
    http
      .post(`/incidents/${id}/accept`, ambulanceId ? { ambulanceId } : {})
      .then((r) => r.data.data),
  updateIncidentStatus: (id, status, note = "") =>
    http.patch(`/incidents/${id}/status`, { status, note }).then((r) => r.data.data),
  simulateIncident: (id, action) =>
    http.post(`/incidents/${id}/simulate`, { action }).then((r) => r.data.data),
  trackByToken: (token) => http.get(`/incidents/track/${token}`).then((r) => r.data.data),
  getIncidentNotifications: (id) =>
    http.get(`/incidents/${id}/notifications`).then((r) => r.data.data),

  // Hospitals
  getNearestHospitals: (lng, lat, limit = 3) =>
    http.get("/hospitals/nearest", { params: { lng, lat, limit } }).then((r) => r.data.data),

  // System Design & Observability (v2)
  getMetrics: () => http.get("/metrics").then((r) => r.data.data),
  getCellCorridor: (cellId) => http.get(`/corridors/cell/${cellId}`).then((r) => r.data.data),
};
