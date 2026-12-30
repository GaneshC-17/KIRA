import { useCallback, useEffect, useState } from "react";
import { Activity, Cpu, MailCheck, RefreshCw, Route, ShieldCheck, Radio } from "lucide-react";
import { api } from "../api/endpoints.js";
import { coordToCellId, DEFAULT_CENTER_GEOJSON, extractErrorMessage } from "../utils/geo.js";

function StatCard({ label, value, sub, tone = "default" }) {
  const tones = {
    default: "border-slate-200 bg-white text-slate-900",
    good: "border-emerald-200 bg-emerald-50/70 text-emerald-950",
    warn: "border-amber-200 bg-amber-50/80 text-amber-950",
    danger: "border-red-200 bg-red-50/80 text-red-950",
  };

  return (
    <div className={`rounded-xl border p-4 shadow-sm ${tones[tone] || tones.default}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="mt-1 text-2xl font-black tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

export default function MetricsPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cellInput, setCellInput] = useState(coordToCellId(DEFAULT_CENTER_GEOJSON));
  const [cellResult, setCellResult] = useState(null);
  const [cellError, setCellError] = useState("");

  const loadMetrics = useCallback(async () => {
    try {
      const res = await api.getMetrics();
      setData(res);
      setError("");
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to load live metrics"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMetrics();
    const timer = setInterval(loadMetrics, 3000);
    return () => clearInterval(timer);
  }, [loadMetrics]);

  const probeCell = async (e) => {
    e.preventDefault();
    setCellError("");
    setCellResult(null);
    try {
      const res = await api.getCellCorridor(cellInput.trim());
      setCellResult(res);
    } catch (err) {
      setCellError(extractErrorMessage(err, "Invalid cell ID"));
    }
  };

  const outbox = data?.outbox || { pending: 0, processing: 0, completed: 0, deadLetter: 0 };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">System Health &amp; SLO Metrics</h1>
          <p className="text-xs text-slate-500">
            Live telemetry from <code>GET /api/metrics</code> (auto-refreshes every 3s)
          </p>
        </div>
        <button
          type="button"
          onClick={loadMetrics}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Now
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading live SLO metrics…
        </div>
      ) : (
        data && (
          <>
            <section>
              <h2 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                <Activity className="h-4 w-4 text-emerald-600" />
                Atomic Dispatch Engine
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Dispatches Accepted"
                  value={data.dispatch.accepted}
                  sub="Won atomic lock"
                  tone="good"
                />
                <StatCard
                  label="Race Conflicts (409)"
                  value={data.dispatch.conflicts409}
                  sub={`Conflict rate: ${(data.dispatch.conflictRate * 100).toFixed(1)}%`}
                  tone={data.dispatch.conflicts409 > 0 ? "warn" : "default"}
                />
                <StatCard
                  label="SOS → Dispatch p50"
                  value={`${data.dispatch.sosToDispatchP50Ms} ms`}
                  sub={`${data.dispatch.samples} samples`}
                />
                <StatCard
                  label="SOS → Dispatch p95"
                  value={`${data.dispatch.sosToDispatchP95Ms} ms`}
                  sub={`Uptime: ${data.uptimeSeconds}s`}
                />
              </div>
            </section>

            <section>
              <h2 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                <MailCheck className="h-4 w-4 text-blue-600" />
                Transactional Outbox &amp; DLQ Worker
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Pending"
                  value={outbox.pending}
                  sub="Queued for async retry"
                  tone={outbox.pending > 0 ? "warn" : "default"}
                />
                <StatCard
                  label="Processing"
                  value={outbox.processing}
                  sub="Claimed by worker"
                />
                <StatCard
                  label="Completed"
                  value={outbox.completed}
                  sub="Logged to NotificationLog"
                  tone="good"
                />
                <StatCard
                  label="Dead Letter (DLQ)"
                  value={outbox.deadLetter}
                  sub="Exceeded max attempts"
                  tone={outbox.deadLetter > 0 ? "danger" : "default"}
                />
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <section>
                <h2 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <Route className="h-4 w-4 text-amber-600" />
                  Routing &amp; O(cells) Fan-Out
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  <StatCard
                    label="OSRM Calls"
                    value={data.routing.osrmCalls}
                    sub={`Fallback rate: ${(data.routing.fallbackRate * 100).toFixed(1)}%`}
                  />
                  <StatCard
                    label="OSRM Fallbacks"
                    value={data.routing.osrmFallbacks}
                    sub="25-pt interpolation"
                  />
                  <StatCard
                    label="Cell Alerts Emitted"
                    value={data.corridor.alertsEmitted}
                    sub="O(cells) broadcasts"
                  />
                  <StatCard
                    label="Cell Clears Emitted"
                    value={data.corridor.clearsEmitted}
                    sub="Cleared after pass"
                  />
                </div>
              </section>

              <section>
                <h2 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <ShieldCheck className="h-4 w-4 text-indigo-600" />
                  Telemetry Guard &amp; Self-Healing
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  <StatCard
                    label="Stale GPS Dropped"
                    value={data.telemetry.staleDropped}
                    sub="Out-of-order guard"
                  />
                  <StatCard
                    label="Reconciliation Repairs"
                    value={data.reconciliation.repairs}
                    sub="Auto-healed state"
                  />
                </div>

                <form
                  onSubmit={probeCell}
                  className="mt-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Radio className="h-3.5 w-3.5 text-emerald-600" />
                    Edge-Cache Corridor Probe (<code>GET /api/corridors/cell/:cellId</code>)
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={cellInput}
                      onChange={(e) => setCellInput(e.target.value)}
                      placeholder="cell:8647_51729"
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs outline-none focus:border-slate-900"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Check Cell
                    </button>
                  </div>
                  {cellError && <p className="mt-2 text-xs text-red-600">{cellError}</p>}
                  {cellResult && (
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 p-2.5 text-[11px] text-emerald-300">
                      {JSON.stringify(cellResult, null, 2)}
                    </pre>
                  )}
                </form>
              </section>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-100/70 px-4 py-2.5 text-xs text-slate-600">
              <Cpu className="h-4 w-4 text-slate-500" />
              Started at <strong>{new Date(data.startedAt).toLocaleString()}</strong> · Every API
              response also includes an <code>X-Request-Id</code> correlation header.
            </div>
          </>
        )
      )}
    </div>
  );
}
