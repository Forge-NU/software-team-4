import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Platform } from "react-native";

import * as api from "@/api/auth";

const STORAGE_KEY = "session";

// SecureStore only works on iOS and Android, so web falls back to localStorage.
async function loadSession(): Promise<api.Session | null> {
  const saved =
    Platform.OS === "web"
      ? localStorage.getItem(STORAGE_KEY)
      : await SecureStore.getItemAsync(STORAGE_KEY);
  return saved ? JSON.parse(saved) : null;
}

async function saveSession(session: api.Session) {
  const value = JSON.stringify(session);
  if (Platform.OS === "web") localStorage.setItem(STORAGE_KEY, value);
  else await SecureStore.setItemAsync(STORAGE_KEY, value);
}

async function clearSession() {
  if (Platform.OS === "web") localStorage.removeItem(STORAGE_KEY);
  else await SecureStore.deleteItemAsync(STORAGE_KEY);
}

type SessionState = {
  session: api.Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  createAccount: (email: string, password: string) => Promise<void>;
  continueAsGuest: () => Promise<void>;
  logOut: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<api.Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function restore() {
      const saved = await loadSession().catch(() => null);
      setSession(saved);
      setLoading(false);

      if (saved && !(await api.isTokenValid(saved.token))) {
        await clearSession();
        setSession(null);
      }
    }
    restore();
  }, []);

  async function start(newSession: api.Session) {
    await saveSession(newSession);
    setSession(newSession);
  }

  async function logOut() {
    if (session) api.logOut(session.token).catch(() => {});
    await clearSession();
    setSession(null);
  }

  return (
    <SessionContext.Provider
      value={{
        session,
        loading,
        signIn: async (email, password) => start(await api.signIn(email, password)),
        createAccount: async (email, password) =>
          start(await api.createAccount(email, password)),
        continueAsGuest: async () => start(await api.continueAsGuest()),
        logOut,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used within SessionProvider");
  return value;
}
