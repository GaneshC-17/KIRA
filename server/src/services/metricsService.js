const MAX_SAMPLES = 200;

const state = {
  startedAt: new Date().toISOString(),
  dispatchAccepted: 0,
  dispatchConflicts409: 0,
  osrmCalls: 0,
  osrmFallbacks: 0,
  corridorAlertsEmitted: 0,
  corridorClearsEmitted: 0,
  staleTelemetryDropped: 0,
  reconciliationRepairs: 0,
  sosToDispatchSamplesMs: [],
};

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx]);
}

export const metrics = {
  inc(key, by = 1) {
    if (typeof state[key] === "number") {
      state[key] += by;
    }
  },
  recordSosToDispatchMs(ms) {
    if (!Number.isFinite(ms) || ms < 0) return;
    state.sosToDispatchSamplesMs.push(ms);
    if (state.sosToDispatchSamplesMs.length > MAX_SAMPLES) {
      state.sosToDispatchSamplesMs.shift();
    }
  },
  snapshot() {
    const sorted = [...state.sosToDispatchSamplesMs].sort((a, b) => a - b);
    const totalDispatchAttempts = state.dispatchAccepted + state.dispatchConflicts409;
    return {
      startedAt: state.startedAt,
      uptimeSeconds: Math.round(process.uptime()),
      dispatch: {
        accepted: state.dispatchAccepted,
        conflicts409: state.dispatchConflicts409,
        conflictRate:
          totalDispatchAttempts > 0
            ? Number((state.dispatchConflicts409 / totalDispatchAttempts).toFixed(3))
            : 0,
        sosToDispatchP50Ms: percentile(sorted, 50),
        sosToDispatchP95Ms: percentile(sorted, 95),
        samples: sorted.length,
      },
      routing: {
        osrmCalls: state.osrmCalls,
        osrmFallbacks: state.osrmFallbacks,
        fallbackRate:
          state.osrmCalls > 0 ? Number((state.osrmFallbacks / state.osrmCalls).toFixed(3)) : 0,
      },
      corridor: {
        alertsEmitted: state.corridorAlertsEmitted,
        clearsEmitted: state.corridorClearsEmitted,
      },
      telemetry: {
        staleDropped: state.staleTelemetryDropped,
      },
      reconciliation: {
        repairs: state.reconciliationRepairs,
      },
    };
  },
  reset() {
    state.dispatchAccepted = 0;
    state.dispatchConflicts409 = 0;
    state.osrmCalls = 0;
    state.osrmFallbacks = 0;
    state.corridorAlertsEmitted = 0;
    state.corridorClearsEmitted = 0;
    state.staleTelemetryDropped = 0;
    state.reconciliationRepairs = 0;
    state.sosToDispatchSamplesMs = [];
  },
};
