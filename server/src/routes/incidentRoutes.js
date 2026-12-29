import { Router } from "express";
import {
  acceptIncidentHandler,
  acceptIncidentSchema,
  createIncidentHandler,
  createIncidentSchema,
  getIncidentByIdHandler,
  getIncidentNotificationsHandler,
  incidentIdParamSchema,
  listActiveIncidentsHandler,
  listActiveSchema,
  simulateIncidentHandler,
  simulateSchema,
  trackIncidentByTokenHandler,
  updateIncidentStatusHandler,
  updateStatusSchema,
} from "../controllers/incidentController.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();

// Public tracking route MUST come before /:id so "track" is not matched as ObjectId
router.get("/track/:token", trackIncidentByTokenHandler);

router.post("/", requireAuth, validate(createIncidentSchema), createIncidentHandler);
router.get("/active", requireAuth, validate(listActiveSchema), listActiveIncidentsHandler);
router.get("/:id", requireAuth, validate(incidentIdParamSchema), getIncidentByIdHandler);
router.post(
  "/:id/accept",
  requireAuth,
  requireRole("responder"),
  validate(acceptIncidentSchema),
  acceptIncidentHandler
);
router.patch("/:id/status", requireAuth, validate(updateStatusSchema), updateIncidentStatusHandler);
router.post(
  "/:id/simulate",
  requireAuth,
  requireRole("responder"),
  validate(simulateSchema),
  simulateIncidentHandler
);
router.get(
  "/:id/notifications",
  requireAuth,
  validate(incidentIdParamSchema),
  getIncidentNotificationsHandler
);

export default router;
