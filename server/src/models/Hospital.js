import mongoose from "mongoose";
import { geoPointSchema } from "./geoPointSchema.js";

const hospitalSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    address: { type: String, required: true, trim: true },
    availableBeds: { type: Number, min: 0, default: 5 },
    emergencyPhone: { type: String, default: "108", trim: true },
    location: {
      type: geoPointSchema,
      required: true,
    },
  },
  { timestamps: true }
);

hospitalSchema.index({ location: "2dsphere" });

export const Hospital = mongoose.model("Hospital", hospitalSchema);
