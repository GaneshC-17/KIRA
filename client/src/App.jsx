import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext.jsx";
import { useSocket } from "./hooks/useSocket.js";
import Navbar from "./components/Navbar.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import SosPage from "./pages/SosPage.jsx";
import DispatchPage from "./pages/DispatchPage.jsx";
import CommuterPage from "./pages/CommuterPage.jsx";
import FamilyTrackPage from "./pages/FamilyTrackPage.jsx";
import MetricsPage from "./pages/MetricsPage.jsx";

function AppShell() {
  const { socket, connected } = useSocket();

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar connected={connected} />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/track/:token" element={<FamilyTrackPage socket={socket} />} />
        <Route path="/metrics" element={<MetricsPage />} />
        <Route
          path="/sos"
          element={
            <ProtectedRoute>
              <SosPage socket={socket} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dispatch"
          element={
            <ProtectedRoute>
              <DispatchPage socket={socket} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/commuter"
          element={
            <ProtectedRoute>
              <CommuterPage socket={socket} />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </BrowserRouter>
  );
}
