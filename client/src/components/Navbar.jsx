import { Link, useLocation, useNavigate } from "react-router-dom";
import { Activity, BarChart3, LogOut, Navigation, ShieldAlert, Radio } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";

export default function Navbar({ connected }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const navLinkClass = (path) =>
    `flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
      location.pathname === path
        ? "bg-slate-900 text-white"
        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4">
        <Link
          to={
            user
              ? user.role === "responder"
                ? "/dispatch"
                : user.role === "commuter"
                  ? "/commuter"
                  : "/sos"
              : "/login"
          }
          className="flex items-center gap-2"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-white font-bold shadow-sm">
            K
          </span>
          <span className="text-base font-bold tracking-tight text-slate-900">KIRA</span>
          {typeof connected === "boolean" && (
            <span
              title={connected ? "Real-time connected" : "Reconnecting..."}
              className={`ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                connected ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
              }`}
            >
              <Radio className="h-3 w-3" />
              {connected ? "Live" : "Offline"}
            </span>
          )}
        </Link>

        {user && (
          <nav className="flex items-center gap-1 sm:gap-2">
            <Link to="/sos" className={navLinkClass("/sos")}>
              <ShieldAlert className="h-4 w-4" />
              <span className="hidden sm:inline">SOS</span>
            </Link>
            <Link to="/dispatch" className={navLinkClass("/dispatch")}>
              <Activity className="h-4 w-4" />
              <span className="hidden sm:inline">Dispatch</span>
            </Link>
            <Link to="/commuter" className={navLinkClass("/commuter")}>
              <Navigation className="h-4 w-4" />
              <span className="hidden sm:inline">Commuter</span>
            </Link>
            <Link to="/metrics" className={navLinkClass("/metrics")}>
              <BarChart3 className="h-4 w-4" />
              <span className="hidden sm:inline">Metrics</span>
            </Link>

            <div className="ml-2 hidden border-l border-slate-200 pl-3 text-right md:block">
              <div className="text-xs font-semibold text-slate-900">{user.name}</div>
              <div className="text-[11px] capitalize text-slate-500">{user.role}</div>
            </div>

            <button
              onClick={handleLogout}
              className="ml-1 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </nav>
        )}
      </div>
    </header>
  );
}
