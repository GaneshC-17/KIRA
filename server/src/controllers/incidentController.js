import { z } from "zod";
import { Incident } from "../models/Incident.js";
import { NotificationLog } from "../models/NotificationLog.js";
import { AppError } from "../utils/AppError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { toGeoJsonPoint } from "../utils/geoUtils.js";
import { latSchema, lngSchema, objectIdSchema } from "../middleware/validate.js";
import {
  acceptIncident,
  createIncident,
  serializeIncident,
  serializePublicIncident,
  transitionIncidentStatus,
} from "../services/dispatchService.js";
import { INCIDENT_STATES, isTerminalStatus } from "../services/incidentFsm.js";
import { clearIncidentCells, emitPointCellAlerts } from "../services/corridorService.js";
import { dispatchNotification } from "../services/notificationAdapter.js";
import { startSimulation, stopSimulation } from "../services/simulatorService.js";
import { getIO } from "../sockets/socketServer.js";

const ACTIVE_STATUSES = [
  INCIDENT_STATES.ACTIVE,
  INCIDENT_STATES.DISPATCHED,
  INCIDENT_STATES.EN_ROUTE_TO_SCENE,
  INCIDENT_STATES.PATIENT_PICKED_UP,
  INCIDENT_STATES.EN_ROUTE_TO_HOSPITAL,
];

function assertCanReadIncident(incident, user) {
  if (user.role === "responder") return;
  if (incident.reportedBy?.toString() === user._id.toString()) return;
  throw new AppError(403, "FORBIDDEN", "You do not have permission to view this incident");
}

function broadcastIncidentUpdate(io, incident) {
  const safeIncident = serializePublicIncident(incident);
  io?.to("responders").emit("incident:updated", { incident: serializeIncident(incident) });
  io?.to(`incident:${incident._id}`).emit("incident:updated", { incident: safeIncident });
  io?.emit("incident:updated", { incident: safeIncident });
}

export const createIncidentSchema = z.object({
  body: z.object({
    lng: lngSchema,
    lat: latSchema,
    severity: z.enum(["HIGH", "CRITICAL"]).optional().default("HIGH"),
    triggerSource: z.enum(["SOS_BUTTON", "SIMULATED_IMPACT"]).optional().default("SOS_BUTTON"),
    notes: z.string().trim().max(500).optional().default(""),
  }),
});

export const incidentIdParamSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
});

export const acceptIncidentSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
  body: z
    .object({
      ambulanceId: objectIdSchema.optional(),
    })
    .optional()
    .default({}),
});

export const updateStatusSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
  body: z.object({
    status: z.enum(Object.values(INCIDENT_STATES)),
    note: z.string().trim().max(300).optional().default(""),
  }),
});

export const listActiveSchema = z.object({
  query: z.object({
    lng: lngSchema.optional(),
    lat: latSchema.optional(),
    radiusKm: z.coerce.number().min(0.5).max(100).optional().default(15),
  }),
});

export const simulateSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
  body: z.object({
    action: z.enum(["start", "stop"]),
  }),
});

export const createIncidentHandler = asyncHandler(async (req, res) => {
  const idempotencyKey = req.header("Idempotency-Key")?.trim();
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
    throw new AppError(
      400,
      "MISSING_IDEMPOTENCY_KEY",
      "Idempotency-Key header is required (8-128 characters)"
    );
  }

  const { incident, replayed } = await createIncident({
    user: req.user,
    lng: req.body.lng,
    lat: req.body.lat,
    severity: req.body.severity,
    triggerSource: req.body.triggerSource,
    notes: req.body.notes,
    idempotencyKey,
  });

  if (!replayed) {
    const io = getIO();
    const safeIncident = serializePublicIncident(incident);
    io?.to("responders").emit("incident:created", { incident: serializeIncident(incident) });
    io?.emit("incident:created", { incident: safeIncident });

    const alertedCells = emitPointCellAlerts({
      io,
      incidentId: incident._id,
      centerPoint: incident.location.coordinates,
      radiusMeters: incident.corridorRadiusMeters,
      alertType: "ACCIDENT_NEARBY",
      message: "Accident reported ahead — please slow down or take an alternate route.",
      routeHint: "Keep left lane clear for incoming emergency responders.",
    });

    await dispatchNotification({
      incidentId: incident._id,
      channel: "COMMUTER_PUSH",
      recipient: `geohash:${alertedCells.size}_cells`,
      payload: {
        alertedCellCount: alertedCells.size,
        radiusMeters: incident.corridorRadiusMeters,
        alertType: "ACCIDENT_NEARBY",
      },
    });
  }

  res.status(replayed ? 200 : 201).json({
    success: true,
    data: { incident: serializeIncident(incident), replayed },
  });
});

export const listActiveIncidentsHandler = asyncHandler(async (req, res) => {
  const { lng, lat, radiusKm } = req.query;

  let query;
  if (lng !== undefined && lat !== undefined) {
    query = Incident.find({
      status: { $in: ACTIVE_STATUSES },
      location: {
        $near: {
          $geometry: toGeoJsonPoint(lng, lat),
          $maxDistance: radiusKm * 1000,
        },
      },
    });
  } else {
    query = Incident.find({
      status: { $in: ACTIVE_STATUSES },
    }).sort({ createdAt: -1 });
  }

  const incidents = await query
    .populate("assignedAmbulanceId", "code status location")
    .populate("targetHospitalId", "name address availableBeds emergencyPhone location")
    .limit(50);

  res.status(200).json({
    success: true,
    data: { incidents: incidents.map(serializePublicIncident) },
  });
});

export const getIncidentByIdHandler = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id)
    .populate("assignedAmbulanceId", "code status location responderId activeIncidentId")
    .populate("targetHospitalId", "name address availableBeds emergencyPhone location");

  if (!incident) {
    throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }

  assertCanReadIncident(incident, req.user);

  res.status(200).json({
    success: true,
    data: { incident: serializeIncident(incident) },
  });
});

export const acceptIncidentHandler = asyncHandler(async (req, res) => {
  const incident = await acceptIncident({
    incidentId: req.params.id,
    responderUser: req.user,
    ambulanceId: req.body?.ambulanceId,
  });

  broadcastIncidentUpdate(getIO(), incident);

  res.status(200).json({
    success: true,
    data: { incident: serializeIncident(incident) },
  });
});

export const updateIncidentStatusHandler = asyncHandler(async (req, res) => {
  const incident = await transitionIncidentStatus({
    incidentId: req.params.id,
    nextStatus: req.body.status,
    note: req.body.note,
    actor: req.user,
  });

  const io = getIO();
  // Stop simulator on terminal states AND when an incident is released back to ACTIVE
  if (isTerminalStatus(incident.status) || incident.status === INCIDENT_STATES.ACTIVE) {
    stopSimulation(incident._id, io);
    clearIncidentCells(incident._id, io);
  }
  broadcastIncidentUpdate(io, incident);

  res.status(200).json({
    success: true,
    data: { incident: serializeIncident(incident) },
  });
});

export const simulateIncidentHandler = asyncHandler(async (req, res) => {
  const io = getIO();
  const result =
    req.body.action === "start"
      ? await startSimulation(req.params.id, io)
      : stopSimulation(req.params.id, io);

  res.status(200).json({
    success: true,
    data: result,
  });
});

export const trackIncidentByTokenHandler = asyncHandler(async (req, res) => {
  const incident = await Incident.findOne({ trackingToken: req.params.token })
    .populate("assignedAmbulanceId", "code status location")
    .populate("targetHospitalId", "name address availableBeds emergencyPhone location")
    .lean();

  if (!incident) {
    throw new AppError(404, "INCIDENT_NOT_FOUND", "Tracking link not found");
  }

  // Return public read-only snapshot — no reporter email/phone/private identifiers
  const notifications = await NotificationLog.find({ incidentId: incident._id })
    .sort({ createdAt: -1 })
    .select("channel recipient status attempts createdAt")
    .lean();

  res.status(200).json({
    success: true,
    data: {
      incident: {
        _id: incident._id,
        status: incident.status,
        severity: incident.severity,
        triggerSource: incident.triggerSource,
        location: incident.location,
        assignedAmbulanceId: incident.assignedAmbulanceId,
        targetHospitalId: incident.targetHospitalId,
        routeToScene: incident.routeToScene,
        routeToHospital: incident.routeToHospital,
        corridorRadiusMeters: incident.corridorRadiusMeters,
        etaSeconds: incident.etaSeconds,
        timeline: incident.timeline,
        trackingToken: incident.trackingToken,
        createdAt: incident.createdAt,
        updatedAt: incident.updatedAt,
      },
      notifications,
    },
  });
});

export const getIncidentNotificationsHandler = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id).select("reportedBy");
  if (!incident) {
    throw new AppError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }

  assertCanReadIncident(incident, req.user);

  const notifications = await NotificationLog.find({ incidentId: req.params.id })
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    data: { notifications },
  });
});
