import { AlertTriangle, CheckCircle2, Siren } from "lucide-react";
import { formatDistance } from "../utils/geo.js";

export default function AlertBanner({ alert, clearedMessage }) {
  if (!alert && clearedMessage) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 shadow-sm">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
        <div>
          <h3 className="text-sm font-bold">Corridor Cleared</h3>
          <p className="text-xs text-emerald-800">{clearedMessage}</p>
        </div>
      </div>
    );
  }

  if (!alert) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-emerald-900">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
        <div>
          <h3 className="text-sm font-semibold">All Clear</h3>
          <p className="text-xs text-emerald-700">
            No active emergency corridors near your pin. Drag your pin closer to an active incident
            to test geofenced alerts.
          </p>
        </div>
      </div>
    );
  }

  const isAmbulance = alert.alertType === "AMBULANCE_APPROACHING";

  return (
    <div
      className={`flex items-start gap-3 rounded-xl border p-4 shadow-md transition ${
        isAmbulance
          ? "animate-pulse border-red-400 bg-red-600 text-white"
          : "border-amber-300 bg-amber-50 text-amber-950"
      }`}
    >
      {isAmbulance ? (
        <Siren className="mt-0.5 h-6 w-6 shrink-0 text-white" />
      ) : (
        <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
      )}
      <div className="flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold tracking-tight">
            {isAmbulance ? "AMBULANCE APPROACHING — CLEAR LANE" : "ACCIDENT REPORTED AHEAD"}
          </h3>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
              isAmbulance ? "bg-white/20 text-white" : "bg-amber-200 text-amber-900"
            }`}
          >
            {formatDistance(alert.distanceMeters)} away
          </span>
        </div>
        <p className={`mt-1 text-xs ${isAmbulance ? "text-red-50" : "text-amber-900"}`}>
          {alert.message}
        </p>
        {alert.routeHint && (
          <p
            className={`mt-1 text-[11px] font-medium ${isAmbulance ? "text-white/90" : "text-amber-800"}`}
          >
            {alert.routeHint}
          </p>
        )}
      </div>
    </div>
  );
}
