import mongoose from "mongoose";
import { geoPointSchema } from "./geoPointSchema.js";

const timelineEntrySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: "", maxlength: 300 },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const incidentSchema = new mongoose.Schema(
  {
    reportedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    location: {
      type: geoPointSchema,
      required: true,
    },
    severity: {
      type: String,
      enum: ["HIGH", "CRITICAL"],
      default: "HIGH",
    },
    triggerSource: {
      type: String,
      enum: ["SOS_BUTTON", "SIMULATED_IMPACT"],
      default: "SOS_BUTTON",
    },
    notes: { type: String, maxlength: 500, default: "" },
    status: {
      type: String,
      enum: [
        "ACTIVE",
        "DISPATCHED",
        "EN_ROUTE_TO_SCENE",
        "PATIENT_PICKED_UP",
        "EN_ROUTE_TO_HOSPITAL",
        "RESOLVED",
        "CANCELLED",
      ],
      default: "ACTIVE",
      required: true,
    },
    idempotencyKey: { type: String, required: true },
    trackingToken: { type: String, required: true },
    assignedAmbulanceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ambulance",
      default: null,
    },
    targetHospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
      default: null,
    },
    routeToScene: {
      type: [[Number]],
      default: [],
    },
    routeToHospital: {
      type: [[Number]],
      default: [],
    },
    corridorRadiusMeters: { type: Number, default: 600 },
    etaSeconds: { type: Number, default: null },
    timeline: {
      type: [timelineEntrySchema],
      default: [],
    },
  },
  { timestamps: true }
);

incidentSchema.index({ location: "2dsphere" });
incidentSchema.index({ idempotencyKey: 1 }, { unique: true });
incidentSchema.index({ trackingToken: 1 }, { unique: true });
incidentSchema.index({ status: 1, createdAt: -1 });

export const Incident = mongoose.model("Incident", incidentSchema);
