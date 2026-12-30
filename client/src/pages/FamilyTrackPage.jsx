import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/endpoints.js";
import MapView from "../components/MapView.jsx";
import StatusTimeline from "../components/StatusTimeline.jsx";
import NotificationLogTable from "../components/NotificationLogTable.jsx";
import { extractErrorMessage, formatEta } from "../utils/geo.js";

export default function FamilyTrackPage({ socket }) {
  const { token } = useParams();
  const [incident, setIncident] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [liveAmbulancePos, setLiveAmbulancePos] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .trackByToken(token)
      .then((data) => {
        if (cancelled) return;
        setIncident(data.incident);
        setNotifications(data.notifications || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(extractErrorMessage(err, "Tracking link not found or expired"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!socket || !incident?._id) return;
    socket.emit("incident:subscribe", { incidentId: incident._id });

    const onUpdated = ({ incident: updated }) => {
      if (updated._id === incident._id) {
        setIncident((prev) => ({ ...prev, ...updated }));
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

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-slate-500">
        Loading live tracking feed…
      </div>
    );
  }

  if (error || !incident) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-lg font-bold text-slate-900">Tracking Link Unavailable</h1>
        <p className="mt-2 text-xs text-slate-500">{error || "Invalid token"}</p>
        <Link
          to="/login"
          className="mt-4 inline-block text-xs font-semibold text-blue-600 hover:underline"
        >
          Go to KIRA Sign In
        </Link>
      </div>
    );
  }

  const ambulances = incident.assignedAmbulanceId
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
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Public Family Live Tracking
            </div>
            <h1 className="mt-0.5 text-xl font-bold text-slate-900">
              Status: {incident.status.replaceAll("_", " ")}
            </h1>
          </div>
          <div className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800">
            ETA: {formatEta(incident.etaSeconds)}
          </div>
        </div>

        <div className="mt-4">
          <MapView
            center={liveAmbulancePos || incident.location.coordinates}
            zoom={13}
            heightClass="h-[360px]"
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
              Live Timeline
            </h3>
            <StatusTimeline timeline={incident.timeline} />
          </div>
          <NotificationLogTable logs={notifications} />
        </div>
      </div>
    </div>
  );
}
