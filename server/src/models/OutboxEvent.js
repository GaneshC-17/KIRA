import mongoose from "mongoose";

const outboxEventSchema = new mongoose.Schema(
  {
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
    idempotencyKey: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ["PENDING", "PROCESSING", "COMPLETED", "DEAD_LETTER"],
      default: "PENDING",
      required: true,
    },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 3, min: 1 },
    nextAttemptAt: { type: Date, default: Date.now },
    lastError: { type: String, default: null },
  },
  { timestamps: true }
);

outboxEventSchema.index({ status: 1, nextAttemptAt: 1 });
outboxEventSchema.index({ incidentId: 1, createdAt: -1 });

export const OutboxEvent = mongoose.model("OutboxEvent", outboxEventSchema);
