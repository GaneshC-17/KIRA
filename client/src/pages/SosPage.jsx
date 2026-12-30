import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Check, MapPin, ShieldAlert, XCircle, Zap } from "lucide-react";
import { api } from "../api/endpoints.js";
import MapView from "../components/MapView.jsx";
import StatusTimeline from "../components/StatusTimeline.jsx";
import NotificationLogTable from "../components/NotificationLogTable.jsx";
import { useGeolocation } from "../hooks/useGeolocation.js";
import { extractErrorMessage, formatEta } from "../utils/geo.js";

const COUNTDOWN_SECONDS = 10;

export default function SosPage({ socket }) {
  const { location, setLocation, sourceNote } = useGeolocation();
  const [notes, setNotes] = useState("");
  const [severity, setSeverity] = useState("CRITICAL");
  const [countdown, setCountdown] = useState(null);
  const [pendingTrigger, setPendingTrigger] = useState("SOS_BUTTON");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [incident, setIncident] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [liveAmbulancePos, setLiveAmbulancePos] = useState(null);
  const [copied, setCopied] = useState(false);

  const timerRef = useRef(null);

  const submitSos = useCallback(
    async (triggerSource) => {
      setSending(true);
      setError("");
      try {
        const key = crypto.randomUUID();
        const data = await api.createIncident(
          {
            lng: location[0],
            lat: location[1],
            severity,
            triggerSource,
            notes,
          },
          key
        );
        setIncident(data.incident);
        const logData = await api.getIncidentNotifications(data.incident._id);
        setNotifications(logData.notifications || []);
      } catch (err) {
        setError(extractErrorMessage(err, "Failed to send SOS alert"));
      } finally {
        setSending(false);
      }
    },
    [location, notes, severity]
  );

  const startCountdown = (triggerSource) => {
    setError("");
    setPendingTrigger(triggerSource);
    setCountdown(COUNTDOWN_SECONDS);
  };

  const cancelCountdown = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setCountdown(null);
  };

  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      cancelCountdown();
      submitSos(pendingTrigger);
      return;
    }
    timerRef.current = setTimeout(() => {
      setCountdown((prev) => (prev === null ? null : prev - 1));
    }, 1000);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [countdown, pendingTrigger, submitSos]);

  // Subscribe to live incident updates
  useEffect(() => {
    if (!socket || !incident?._id) return;
    socket.emit("incident:subscribe", { incidentId: incident._id });

    const onUpdated = ({ incident: updated }) => {
      if (updated._id === incident._id) {
        setIncident(updated);
      }
    };
    const onMoved = (payload) => {
      if (payload.incidentId === incident._id) {
        setLiveAmbulancePos(payload.location);
        setIncident((prev) => (prev ? { ...prev, etaSeconds: payload.etaSeconds } : prev));
      }
    };

    socket.on("incident:updated", onUpdated);
    socket.on("ambulance:moved", onMoved);

    return () => {
      socket.emit("incident:unsubscribe", { incidentId: incident._id });
      socket.off("incident:updated", onUpdated);
      socket.off("ambulance:moved", onMoved);
    };
  }, [socket, incident?._id]);

  const handleCancelIncident = async () => {
    if (!incident) return;
    setError("");
    try {
      const data = await api.updateIncidentStatus(
        incident._id,
        "CANCELLED",
        "Cancelled by reporter"
      );
      setIncident(data.incident);
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to cancel incident"));
    }
  };

  const copyTrackingLink = async () => {
    if (!incident?.trackingToken) return;
    const url = `${window.location.origin}/track/${incident.trackingToken}`;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const ambulances = incident?.assignedAmbulanceId
    ? [
        {
          ...incident.assignedAmbulanceId,
          location: liveAmbulancePos
            ? { type: "Point", coordinates: liveAmbulancePos }
            : incident.assignedAmbulanceId.location,
        },
      ]
    : [];

  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Emergency SOS</h1>
          <p className="flex items-center gap-1 text-xs text-slate-500">
            <MapPin className="h-3.5 w-3.5 text-indigo-600" />
            {sourceNote}
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {!incident ? (
        <div className="space-y-4">
          {countdown !== null ? (
            <div className="rounded-2xl border-2 border-red-500 bg-red-600 p-6 text-center text-white shadow-lg">
              <div className="text-xs font-semibold uppercase tracking-widest text-red-100">
                Sending {pendingTrigger === "SIMULATED_IMPACT" ? "Impact" : "SOS"} Alert In
              </div>
              <div className="my-3 text-6xl font-black tabular-nums">{countdown}s</div>
              <div className="mx-auto mb-5 h-2 w-full max-w-xs overflow-hidden rounded-full bg-red-800">
                <div
                  className="h-full bg-white transition-all duration-1000"
                  style={{ width: `${(countdown / COUNTDOWN_SECONDS) * 100}%` }}
                />
              </div>
              <button
                type="button"
                onClick={cancelCountdown}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-red-700 shadow transition hover:bg-red-50"
              >
                <XCircle className="h-5 w-5" />
                False Alarm — Cancel SOS
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
              <button
                type="button"
                disabled={sending}
                onClick={() => startCountdown("SOS_BUTTON")}
                className="mx-auto flex h-36 w-36 flex-col items-center justify-center rounded-full bg-red-600 text-white shadow-xl transition hover:scale-105 hover:bg-red-700 active:scale-95 disabled:opacity-60"
              >
                <ShieldAlert className="mb-1 h-10 w-10" />
                <span className="text-xl font-black tracking-wide">SOS</span>
                <span className="text-[10px] font-medium text-red-100">10s cancel window</span>
              </button>

              <div className="mt-5 flex justify-center">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => startCountdown("SIMULATED_IMPACT")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Simulate Impact Trigger (Demo)
                </button>
              </div>

              <div className="mt-5 grid gap-3 text-left sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Severity</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="HIGH">HIGH</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Optional Notes
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Two-wheeler collision near signal"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <div className="mb-2 text-xs font-medium text-slate-600">
              Drag pin or click map to set exact accident coordinates (
              <code>
                [{location[0].toFixed(4)}, {location[1].toFixed(4)}]
              </code>
              )
            </div>
            <MapView
              center={location}
              zoom={14}
              heightClass="h-[320px]"
              corridorCircle={{ center: location, radiusMeters: 600 }}
              draggablePin={{
                position: location,
                onDragEnd: setLocation,
                label: "Incident location (drag to adjust)",
              }}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Live Incident Status
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-700">
                    {incident.status.replaceAll("_", " ")}
                  </span>
                  {incident.etaSeconds !== null && (
                    <span className="text-xs font-semibold text-slate-700">
                      ETA: {formatEta(incident.etaSeconds)}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={copyTrackingLink}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? "Copied!" : "Copy Family Track Link"}
                </button>
                {(incident.status === "ACTIVE" || incident.status === "DISPATCHED") && (
                  <button
                    type="button"
                    onClick={handleCancelIncident}
                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    Cancel Incident
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4">
              <MapView
                center={incident.location.coordinates}
                zoom={13}
                heightClass="h-[280px]"
                incidents={[incident]}
                ambulances={ambulances}
                hospitals={incident.targetHospitalId ? [incident.targetHospitalId] : []}
                routeToScene={incident.routeToScene || []}
                routeToHospital={incident.routeToHospital || []}
                corridorCircle={{
                  center: liveAmbulancePos || incident.location.coordinates,
                  radiusMeters: incident.corridorRadiusMeters || 600,
                }}
              />
            </div>

            <div className="mt-5 grid gap-5 md:grid-cols-2">
              <div>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Response Timeline
                </h3>
                <StatusTimeline timeline={incident.timeline} />
              </div>
              <NotificationLogTable logs={notifications} />
            </div>

            {(incident.status === "RESOLVED" || incident.status === "CANCELLED") && (
              <div className="mt-5 border-t border-slate-100 pt-4 text-right">
                <button
                  type="button"
                  onClick={() => {
                    setIncident(null);
                    setLiveAmbulancePos(null);
                    setNotifications([]);
                  }}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Reset SOS View
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
