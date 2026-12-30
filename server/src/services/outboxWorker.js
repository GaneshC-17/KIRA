import { OutboxEvent } from "../models/OutboxEvent.js";
import { NotificationLog } from "../models/NotificationLog.js";
import { env } from "../config/env.js";

let workerTimer = null;
let isProcessing = false;

/**
 * Enqueue an external notification into the Outbox collection.
 * Safe against duplicate idempotencyKey inserts.
 */
export async function enqueueOutboxEvent({
  incidentId,
  channel,
  recipient,
  payload,
  idempotencyKey,
  maxAttempts = 3,
}) {
  try {
    return await OutboxEvent.create({
      incidentId,
      channel,
      recipient,
      payload,
      idempotencyKey,
      maxAttempts,
      status: "PENDING",
      nextAttemptAt: new Date(),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return OutboxEvent.findOne({ idempotencyKey });
    }
    throw err;
  }
}

/**
 * Process due PENDING outbox events atomically with exponential backoff and DLQ.
 * Accepts an optional deliverFn for testing retry/dead-letter behavior deterministically.
 */
export async function processPendingOutboxBatch({ batchSize = 20, deliverFn = null } = {}) {
  let processed = 0;
  let completed = 0;
  let retried = 0;
  let deadLettered = 0;

  for (let i = 0; i < batchSize; i++) {
    const event = await OutboxEvent.findOneAndUpdate(
      {
        status: "PENDING",
        nextAttemptAt: { $lte: new Date() },
      },
      {
        $set: { status: "PROCESSING" },
        $inc: { attempts: 1 },
      },
      { new: true, sort: { nextAttemptAt: 1 } }
    );

    if (!event) break;
    processed += 1;

    try {
      if (deliverFn) {
        await deliverFn(event);
      }

      await NotificationLog.create({
        incidentId: event.incidentId,
        channel: event.channel,
        recipient: event.recipient,
        payload: event.payload,
        status: "SIMULATED",
        attempts: event.attempts,
        errorMessage: null,
      });

      await OutboxEvent.findByIdAndUpdate(event._id, {
        $set: { status: "COMPLETED", lastError: null },
      });
      completed += 1;
    } catch (err) {
      const errorMsg = err?.message || "Delivery failed";
      if (event.attempts >= event.maxAttempts) {
        await OutboxEvent.findByIdAndUpdate(event._id, {
          $set: { status: "DEAD_LETTER", lastError: errorMsg },
        });
        await NotificationLog.create({
          incidentId: event.incidentId,
          channel: event.channel,
          recipient: event.recipient,
          payload: event.payload,
          status: "FAILED",
          attempts: event.attempts,
          errorMessage: errorMsg,
        });
        deadLettered += 1;
      } else {
        // Exponential backoff: 2s, 4s, 8s...
        const backoffMs = Math.pow(2, event.attempts) * 1000;
        await OutboxEvent.findByIdAndUpdate(event._id, {
          $set: {
            status: "PENDING",
            lastError: errorMsg,
            nextAttemptAt: new Date(Date.now() + backoffMs),
          },
        });
        retried += 1;
      }
    }
  }

  return { processed, completed, retried, deadLettered };
}

export function startOutboxWorker(intervalMs = 2000) {
  if (workerTimer || env.NODE_ENV === "test") return;
  workerTimer = setInterval(async () => {
    if (isProcessing) return;
    isProcessing = true;
    try {
      await processPendingOutboxBatch();
    } catch (err) {
      console.error("[OUTBOX] Worker error:", err.message);
    } finally {
      isProcessing = false;
    }
  }, intervalMs);
  workerTimer.unref?.();
}

export function stopOutboxWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
