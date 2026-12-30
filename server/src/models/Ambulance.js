import mongoose from "mongoose";
import { geoPointSchema } from "./geoPointSchema.js";

const ambulanceSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true },
    responderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: ["AVAILABLE", "BUSY"],
      default: "AVAILABLE",
      required: true,
    },
    location: {
      type: geoPointSchema,
      required: true,
    },
    activeIncidentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Incident",
      default: null,
    },
    locationSeq: {
      type: Number,
      default: 0,
      min: 0,
    },
    locationUpdatedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

ambulanceSchema.index({ location: "2dsphere" });
ambulanceSchema.index({ status: 1 });
ambulanceSchema.index({ responderId: 1 });

export const Ambulance = mongoose.model("Ambulance", ambulanceSchema);
