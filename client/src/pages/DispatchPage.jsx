import { useCallback, useEffect, useState } from "react";
import { Play, Square, RefreshCw, Ambulance as AmbulanceIcon, ArrowRight } from "lucide-react";
import { api } from "../api/endpoints.js";
import MapView from "../components/MapView.jsx";
import StatusTimeline from "../components/StatusTimeline.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { DEFAULT_CENTER_GEOJSON, extractErrorMessage, formatEta } from "../utils/geo.js";

const NEXT_STEP_MAP = {
  DISPATCHED: "EN_ROUTE_TO_SCENE",
  EN_ROUTE_TO_SCENE: "PATIENT_PICKED_UP",
  PATIENT_PICKED_UP: "EN_ROUTE_TO_HOSPITAL",
  EN_ROUTE_TO_HOSPITAL: "RESOLVED",
};

export default function DispatchPage({ socket }) {
  const { user, ambulance } = useAuth();
  const [incidents, setIncidents] = useState([]);
  const [hospitals, setHospitals] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [livePositions, setLivePositions] = useState({});
  const [simulatingIds, setSimulatingIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: "", message: "" });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [incData, hospData] = await Promise.all([
        api.getActiveIncidents(),
        api.getNearestHospitals(DEFAULT_CENTER_GEOJSON[0], DEFAULT_CENTER_GEOJSON[1], 10),
      ]);
      setIncidents(incData.incidents || []);
      setHospitals(hospData.hospitals || []);
      if (incData.incidents?.length > 0) {
        setSelectedId((prev) => prev || incData.incidents[0]._id);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: extractErrorMessage(err, "Failed to load dispatch board"),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live socket updates
  useEffect(() => {
    if (!socket) return;

    const onCreated = ({ incident }) => {
      setIncidents((prev) => {
        if (prev.some((i) => i._id === incident._id)) return prev;
        return [incident, ...prev];
      });
      setSelectedId((prev) => prev || incident._id);
      setFeedback({ type: "info", message: "New SOS incident received live!" });
    };

    const onUpdated = ({ incident }) => {
      setIncidents((prev) => {
        if (incident.status === "RESOLVED" || incident.status === "CANCELLED") {
          return prev.filter((i) => i._id !== incident._id);
        }
        const exists = prev.some((i) => i._id === incident._id);
        return exists
          ? prev.map((i) => (i._id === incident._id ? incident : i))
          : [incident, ...prev];
      });
      if (incident.status === "RESOLVED" || incident.status === "CANCELLED") {
        setSimulatingIds((prev) => {
          const next = new Set(prev);
          next.delete(incident._id);
          return next;
        });
      }
    };

    const onMoved = (payload) => {
      setLivePositions((prev) => ({ ...prev, [payload.incidentId]: payload.location }));
      setIncidents((prev) =>
        prev.map((i) =>
          i._id === payload.incidentId ? { ...i, etaSeconds: payload.etaSeconds } : i
        )
      );
    };

    socket.on("incident:created", onCreated);
    socket.on("incident:updated", onUpdated);
    socket.on("ambulance:moved", onMoved);

    return () => {
      socket.off("incident:created", onCreated);
      socket.off("incident:updated", onUpdated);
      socket.off("ambulance:moved", onMoved);
    };
  }, [socket]);

  // Subscribe to selected incident room for live ambulance ticks
  useEffect(() => {
    if (!socket || !selectedId) return;
    socket.emit("incident:subscribe", { incidentId: selectedId });
    return () => {
      socket.emit("incident:unsubscribe", { incidentId: selectedId });
    };
  }, [socket, selectedId]);

  const handleAccept = async (incidentId) => {
    setFeedback({ type: "", message: "" });
    try {
      const data = await api.acceptIncident(incidentId, ambulance?._id);
      setIncidents((prev) => prev.map((i) => (i._id === incidentId ? data.incident : i)));
      setSelectedId(incidentId);
      setFeedback({ type: "success", message: "Dispatch accepted — route locked!" });
    } catch (err) {
      setFeedback({
        type: "error",
        message: extractErrorMessage(err, "Unable to accept incident (may already be claimed)"),
      });
    }
  };

  const handleSimulate = async (incidentId, action) => {
    setFeedback({ type: "", message: "" });
    try {
      await api.simulateIncident(incidentId, action);
      setSimulatingIds((prev) => {
        const next = new Set(prev);
        if (action === "start") next.add(incidentId);
        else next.delete(incidentId);
        return next;
      });
      setFeedback({
        type: "success",
        message: action === "start" ? "Ambulance simulation running…" : "Simulation paused.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: extractErrorMessage(err, "Simulation command failed"),
      });
    }
  };

  const handleNextStep = async (incident) => {
    const nextStatus = NEXT_STEP_MAP[incident.status];
    if (!nextStatus) return;
    try {
      await api.updateIncidentStatus(incident._id, nextStatus, `Manual step to ${nextStatus}`);
    } catch (err) {
      setFeedback({ type: "error", message: extractErrorMessage(err, "Status transition failed") });
    }
  };

  const selected = incidents.find((i) => i._id === selectedId) || incidents[0] || null;
  const activeAmbulances = [];

  if (selected?.assignedAmbulanceId) {
    activeAmbulances.push({
      ...selected.assignedAmbulanceId,
      location: livePositions[selected._id]
        ? { type: "Point", coordinates: livePositions[selected._id] }
        : selected.assignedAmbulanceId.location,
    });
  } else if (ambulance) {
    activeAmbulances.push(ambulance);
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Responder Dispatch Board</h1>
          <p className="text-xs text-slate-500">
            {ambulance
              ? `Assigned unit: ${ambulance.code} (${ambulance.status})`
              : user?.role !== "responder"
                ? "Viewing in read-only mode — sign in as a Responder to accept dispatches."
                : "No linked ambulance found"}
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {feedback.message && (
        <div
          className={`mb-4 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-700"
              : feedback.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-blue-200 bg-blue-50 text-blue-700"
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              Loading active incidents…
            </div>
          ) : incidents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <AmbulanceIcon className="mx-auto mb-2 h-8 w-8 text-slate-300" />
              <div className="text-sm font-semibold text-slate-700">No Active Incidents</div>
              <p className="mt-1 text-xs text-slate-500">
                Open <strong>/sos</strong> in another tab and trigger an SOS alert to watch it
                arrive here live.
              </p>
            </div>
          ) : (
            incidents.map((inc) => {
              const isSelected = selected?._id === inc._id;
              const isSimulating = simulatingIds.has(inc._id);
              const nextStatus = NEXT_STEP_MAP[inc.status];

              return (
                <div
                  key={inc._id}
                  onClick={() => setSelectedId(inc._id)}
                  className={`cursor-pointer rounded-xl border bg-white p-4 shadow-sm transition ${
                    isSelected
                      ? "border-slate-900 ring-1 ring-slate-900"
                      : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        inc.status === "ACTIVE"
                          ? "bg-red-100 text-red-700"
                          : inc.status === "EN_ROUTE_TO_HOSPITAL"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {inc.status.replaceAll("_", " ")}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500">{inc.severity}</span>
                  </div>

                  <p className="mt-2 text-xs text-slate-600">
                    {inc.notes || `Triggered via ${inc.triggerSource}`}
                  </p>

                  {inc.etaSeconds !== null && (
                    <div className="mt-1 text-xs font-semibold text-slate-800">
                      ETA: {formatEta(inc.etaSeconds)}
                    </div>
                  )}

                  {user?.role === "responder" && (
                    <div className="mt-3 flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
                      {inc.status === "ACTIVE" && (
                        <button
                          type="button"
                          onClick={() => handleAccept(inc._id)}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                        >
                          Accept Dispatch
                        </button>
                      )}

                      {inc.assignedAmbulanceId && (
                        <>
                          {isSimulating ? (
                            <button
                              type="button"
                              onClick={() => handleSimulate(inc._id, "stop")}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Square className="h-3 w-3" />
                              Stop Sim
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSimulate(inc._id, "start")}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              <Play className="h-3 w-3" />
                              Start Simulation
                            </button>
                          )}

                          {nextStatus && (
                            <button
                              type="button"
                              onClick={() => handleNextStep(inc)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              {nextStatus.replaceAll("_", " ")}
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {selected && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
                Selected Incident Timeline
              </h3>
              <StatusTimeline timeline={selected.timeline} />
            </div>
          )}
        </div>

        <div className="lg:col-span-7">
          <MapView
            center={selected?.location?.coordinates || DEFAULT_CENTER_GEOJSON}
            zoom={13}
            heightClass="h-[560px]"
            incidents={incidents}
            ambulances={activeAmbulances}
            hospitals={hospitals}
            routeToScene={selected?.routeToScene || []}
            routeToHospital={selected?.routeToHospital || []}
            corridorCircle={
              selected
                ? {
                    center: livePositions[selected._id] || selected.location.coordinates,
                    radiusMeters: selected.corridorRadiusMeters || 600,
                  }
                : null
            }
          />
          <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-500">
            <span>
              <strong className="text-red-600">!</strong> Active Incident
            </span>
            <span>
              <strong className="text-emerald-600">A</strong> Ambulance
            </span>
            <span>
              <strong className="text-blue-600">H</strong> Hospital
            </span>
            <span>
              <strong className="text-amber-600">- -</strong> Route to Scene
            </span>
            <span>
              <strong className="text-emerald-600">—</strong> Green Corridor to Hospital
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
