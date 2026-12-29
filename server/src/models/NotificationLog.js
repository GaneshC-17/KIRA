import mongoose from "mongoose";

const notificationLogSchema = new mongoose.Schema({
  incidentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Incident",
    required: true,
  },
  channel: {
    type: String,
    enum: ["FAMILY_SMS", "POLICE_CAD", "HOSPITAL_ALERT", "COMMUTER_PUSH"],
    required: true,
  },
  recipient: { type: String, required: true, trim: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  status: {
    type: String,
    enum: ["SIMULATED", "SENT", "FAILED"],
    default: "SIMULATED",
    required: true,
  },
  attempts: { type: Number, default: 1, min: 1 },
  errorMessage: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
});

notificationLogSchema.index({ incidentId: 1, createdAt: -1 });

export const NotificationLog = mongoose.model("NotificationLog", notificationLogSchema);
