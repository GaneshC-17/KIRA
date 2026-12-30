import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "../api/endpoints.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ambulance, setAmbulance] = useState(null);
  const [loading, setLoading] = useState(true);

  const hydrate = useCallback(async () => {
    try {
      const data = await api.me();
      setUser(data.user);
      setAmbulance(data.ambulance || null);
    } catch {
      setUser(null);
      setAmbulance(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const login = async (email, password) => {
    const data = await api.login({ email, password });
    setUser(data.user);
    setAmbulance(data.ambulance || null);
    return data.user;
  };

  const register = async (payload) => {
    const data = await api.register(payload);
    setUser(data.user);
    setAmbulance(null);
    return data.user;
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setAmbulance(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, ambulance, setAmbulance, loading, login, register, logout, refresh: hydrate }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
