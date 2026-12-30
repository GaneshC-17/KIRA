import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldAlert, Activity, Navigation } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { extractErrorMessage } from "../utils/geo.js";

const DEMO_ACCOUNTS = [
  {
    label: "Victim",
    email: "victim@demo.com",
    role: "victim",
    icon: ShieldAlert,
    color: "border-red-200 bg-red-50 text-red-700 hover:bg-red-100",
  },
  {
    label: "Responder",
    email: "responder1@demo.com",
    role: "responder",
    icon: Activity,
    color: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
  },
  {
    label: "Commuter",
    email: "commuter@demo.com",
    role: "commuter",
    icon: Navigation,
    color: "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100",
  },
];

function roleHome(role) {
  if (role === "responder") return "/dispatch";
  if (role === "commuter") return "/commuter";
  return "/sos";
}

export default function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("victim");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user =
        mode === "login"
          ? await login(email, password)
          : await register({ name, email, password, role });
      navigate(roleHome(user.role), { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err, "Authentication failed"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async (demoEmail) => {
    setError("");
    setSubmitting(true);
    try {
      const user = await login(demoEmail, "Demo@1234");
      navigate(roleHome(user.role), { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err, "Demo login failed — did you run npm run seed?"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-md flex-col justify-center px-4 py-10">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-600 text-xl font-extrabold text-white shadow">
            K
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            KIRA Emergency Platform
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Real-time SOS dispatch, atomic locking &amp; geofenced ambulance corridors
          </p>
        </div>

        <div className="mb-4 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
            }}
            className={`rounded-md py-1.5 transition ${
              mode === "login" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError("");
            }}
            className={`rounded-md py-1.5 transition ${
              mode === "register" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
            }`}
          >
            Register
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "register" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Arjun Rao"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Password</label>
            <input
              type="password"
              required
              minLength={mode === "register" ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "register" ? "Min 8 characters" : "••••••••"}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
            />
          </div>

          {mode === "register" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              >
                <option value="victim">Victim / SOS User</option>
                <option value="commuter">Commuter</option>
              </select>
              <p className="mt-1 text-[10px] text-slate-400">
                Responder accounts are admin-provisioned — use the Responder demo button below.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? "Please wait…" : mode === "login" ? "Sign In" : "Create Account"}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-100 pt-4">
          <div className="mb-2 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Quick Demo Accounts (Seeded)
          </div>
          <div className="grid grid-cols-3 gap-2">
            {DEMO_ACCOUNTS.map(({ label, email: demoEmail, icon: Icon, color }) => (
              <button
                key={demoEmail}
                type="button"
                disabled={submitting}
                onClick={() => handleDemoLogin(demoEmail)}
                className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition disabled:opacity-50 ${color}`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-center text-[10px] text-slate-400">
            Password for all demo accounts: <code>Demo@1234</code>
          </p>
        </div>
      </div>
    </div>
  );
}
