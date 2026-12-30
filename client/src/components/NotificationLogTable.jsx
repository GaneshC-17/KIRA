export default function NotificationLogTable({ logs = [] }) {
  if (!logs.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
        No notification adapter logs yet.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        Dispatch Notification Adapter Log
      </div>
      <div className="divide-y divide-slate-100">
        {logs.map((log, idx) => (
          <div
            key={log._id || idx}
            className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
          >
            <div className="min-w-0">
              <div className="font-semibold text-slate-800">{log.channel}</div>
              <div className="truncate text-[11px] text-slate-500">{log.recipient}</div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                {log.status}
              </span>
              {log.createdAt && (
                <span className="text-[10px] text-slate-400">
                  {new Date(log.createdAt).toLocaleTimeString()}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500">
        External SMS / 112 CAD dispatches run in <strong>SIMULATED</strong> adapter mode for safe
        local demos.
      </div>
    </div>
  );
}
