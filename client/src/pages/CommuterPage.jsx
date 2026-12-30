import { useEffect, useState } from "react";
import { Crosshair } from "lucide-react";
import { api } from "../api/endpoints.js";
import AlertBanner from "../components/AlertBanner.jsx";
import MapView from "../components/MapView.jsx";
import { useGeolocation } from "../hooks/useGeolocation.js";
import { coordToCellId } from "../utils/geo.js";

export default function CommuterPage({ socket }) {
  const { location, setLocation, sourceNote } = useGeolocation();
  const [alert, setAlert] = useState(null);
  const [clearedMessage, setClearedMessage] = useState("");
  const [activeIncidents, setActiveIncidents] = useState([]);
  const [liveAmbulances, setLiveAmbulances] = useState({});

  // Load active incidents for visual map context
  useEffect(() => {
    api
      .getActiveIncidents()
      .then((d) => setActiveIncidents(d.incidents || []))
      .catch(() => {});
  }, []);

  // Subscribe to active incidents so the commuter map shows live ambulance movement
  useEffect(() => {
    if (!socket || activeIncidents.length === 0) return;
    for (const inc of activeIncidents) {
      socket.emit("incident:subscribe", { incidentId: inc._id });
    }
    return () => {
      for (const inc of activeIncidents) {
        socket.emit("incident:unsubscribe", { incidentId: inc._id });
      }
    };
  }, [socket, activeIncidents]);

  const cellId = coordToCellId(location);

  // O(cells) zero-DB-write subscription: emit ONLY when crossing into a new ~165m grid cell
  useEffect(() => {
    if (!socket) return;
    socket.emit("cell:subscribe", { cellId, lng: location[0], lat: location[1] });
  }, [socket, cellId]);

  // Listen for geofenced alerts only
  useEffect(() => {
    if (!socket) return;

    const onAlert = (payload) => {
      setAlert(payload);
      setClearedMessage("");
    };
    const onClear = (payload) => {
      setAlert(null);
      setClearedMessage(payload?.message || "Corridor cleared. Thank you.");
    };
    const onIncidentCreated = ({ incident }) => {
      setActiveIncidents((prev) =>
        prev.some((i) => i._id === incident._id) ? prev : [incident, ...prev]
      );
    };
    const onIncidentUpdated = ({ incident }) => {
      setActiveIncidents((prev) => {
        if (incident.status === "RESOLVED" || incident.status === "CANCELLED") {
          return prev.filter((i) => i._id !== incident._id);
        }
        return prev.some((i) => i._id === incident._id)
          ? prev.map((i) => (i._id === incident._id ? incident : i))
          : [incident, ...prev];
      });
    };
    const onAmbulanceMoved = (payload) => {
      setLiveAmbulances((prev) => ({
        ...prev,
        [payload.incidentId]: {
          _id: payload.incidentId,
          code: "AMB (Live)",
          status: payload.phase,
          location: { type: "Point", coordinates: payload.location },
        },
      }));
    };

    socket.on("corridor:alert", onAlert);
    socket.on("corridor:clear", onClear);
    socket.on("incident:created", onIncidentCreated);
    socket.on("incident:updated", onIncidentUpdated);
    socket.on("ambulance:moved", onAmbulanceMoved);

    return () => {
      socket.off("corridor:alert", onAlert);
      socket.off("corridor:clear", onClear);
      socket.off("incident:created", onIncidentCreated);
      socket.off("incident:updated", onIncidentUpdated);
      socket.off("ambulance:moved", onAmbulanceMoved);
    };
  }, [socket]);

  const moveNearActiveIncident = () => {
    if (activeIncidents.length === 0) return;
    const [incLng, incLat] = activeIncidents[0].location.coordinates;
    // Offset slightly (~200m) to sit cleanly inside the 600m corridor radius
    setLocation([incLng + 0.0015, incLat + 0.001]);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Commuter Corridor Alerts</h1>
          <p className="text-xs text-slate-500">
            {sourceNote} — only commuters inside an active corridor receive warnings.
          </p>
        </div>

        {activeIncidents.length > 0 && (
          <button
            type="button"
            onClick={moveNearActiveIncident}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <Crosshair className="h-3.5 w-3.5" />
            Move Pin Near Active Incident
          </button>
        )}
      </div>

      <div className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-600 sm:grid-cols-3">
        <div>
          <strong className="text-slate-900">1. Set your driver pin (P):</strong> Click the map,
          drag <strong>P</strong>, or press <em>Move Pin Near Active Incident</em>.
        </div>
        <div>
          <strong className="text-slate-900">2. Enter the 600m zone:</strong> Only drivers inside
          the red dashed corridor get warned to reroute or clear the lane.
        </div>
        <div>
          <strong className="text-slate-900">3. Watch it clear:</strong> Once the ambulance (
          <strong className="text-emerald-700">A</strong>) passes you, the alert turns green.
        </div>
      </div>

      <AlertBanner alert={alert} clearedMessage={clearedMessage} />

      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Pin:{" "}
            <code>
              [{location[0].toFixed(4)}, {location[1].toFixed(4)}]
            </code>{" "}
            · Grid room:{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
              {cellId}
            </code>
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              alert ? "bg-red-100 text-red-700" : "bg-emerald-50 text-emerald-700"
            }`}
          >
            {alert ? "Inside active 600m corridor" : "Outside corridor — no spam alerts"}
          </span>
        </div>
        <MapView
          center={location}
          zoom={13}
          heightClass="h-[480px]"
          incidents={activeIncidents}
          ambulances={Object.values(liveAmbulances)}
          hospitals={
            activeIncidents[0]?.targetHospitalId ? [activeIncidents[0].targetHospitalId] : []
          }
          routeToScene={activeIncidents[0]?.routeToScene || []}
          routeToHospital={activeIncidents[0]?.routeToHospital || []}
          corridorCircle={
            activeIncidents[0]
              ? {
                  center: alert?.location || activeIncidents[0].location.coordinates,
                  radiusMeters: activeIncidents[0].corridorRadiusMeters || 600,
                }
              : null
          }
          draggablePin={{
            position: location,
            onDragEnd: setLocation,
            label: "Your commuter location",
          }}
        />
        <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-500">
          <span>
            <strong className="text-red-600">!</strong> Accident
          </span>
          <span>
            <strong className="text-emerald-600">A</strong> Ambulance (Live)
          </span>
          <span>
            <strong className="text-blue-600">H</strong> Destination Hospital
          </span>
          <span>
            <strong className="text-indigo-600">P</strong> Your Pin
          </span>
          <span>
            <strong className="text-amber-600">- -</strong> Path to Patient
          </span>
          <span>
            <strong className="text-emerald-600">—</strong> Green Corridor to Hospital
          </span>
        </div>
      </div>
    </div>
  );
}
