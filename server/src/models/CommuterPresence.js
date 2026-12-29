import mongoose from "mongoose";
import { geoPointSchema } from "./geoPointSchema.js";

const commuterPresenceSchema = new mongoose.Schema({
  socketId: { type: String, required: true, unique: true },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  location: {
    type: geoPointSchema,
    required: true,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

commuterPresenceSchema.index({ location: "2dsphere" });
commuterPresenceSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 300 });

export const CommuterPresence = mongoose.model("CommuterPresence", commuterPresenceSchema);
