import mongoose from "mongoose";
import { isValidLngLat } from "../utils/geoUtils.js";

/**
 * Reusable Mongoose GeoJSON Point sub-schema in strict [longitude, latitude] order.
 */
export const geoPointSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true,
      default: "Point",
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: isValidLngLat,
        message: "Invalid GeoJSON [lng, lat] coordinates",
      },
    },
  },
  { _id: false }
);
