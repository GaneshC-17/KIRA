import { CheckCircle2, Clock } from "lucide-react";

const STATUS_BADGE = {
  ACTIVE: "bg-red-100 text-red-700",
  DISPATCHED: "bg-amber-100 text-amber-800",
  EN_ROUTE_TO_SCENE: "bg-amber-100 text-amber-800",
  PATIENT_PICKED_UP: "bg-blue-100 text-blue-800",
  EN_ROUTE_TO_HOSPITAL: "bg-emerald-100 text-emerald-800",
  RESOLVED: "bg-emerald-100 text-emerald-800",
  CANCELLED: "bg-slate-200 text-slate-700",
};

export default function StatusTimeline({ timeline = [] }) {
  if (!timeline.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-500">
        No status events recorded yet.
      </div>
    );
  }

  return (
    <ol className="relative space-y-4 border-l-2 border-slate-200 pl-5">
      {timeline.map((entry, idx) => {
        const isLatest = idx === timeline.length - 1;
        return (
          <li key={`${entry.status}-${entry.timestamp || idx}`} className="relative">
            <span
              className={`absolute -left-[29px] flex h-5 w-5 items-center justify-center rounded-full ring-4 ring-white ${
                isLatest ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-600"
              }`}
            >
              {isLatest ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3 w-3" />}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  STATUS_BADGE[entry.status] || "bg-slate-100 text-slate-700"
                }`}
              >
                {entry.status.replaceAll("_", " ")}
              </span>
              {entry.timestamp && (
                <span className="text-[11px] text-slate-400">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
              )}
            </div>
            {entry.note && <p className="mt-1 text-xs text-slate-600">{entry.note}</p>}
          </li>
        );
      })}
    </ol>
  );
}
