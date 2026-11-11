import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";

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
  const sessionRef = useRef<api.Session | null>(null);

  const remember = useCallback((next: api.Session | null) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  // Only the token that failed is removed, so a newer sign-in is left alone.
  const dropIfCurrent = useCallback(
    async (token: string) => {
      if (sessionRef.current?.token !== token) return;
      remember(null);
      const saved = await loadSession().catch(() => null);
      if (saved?.token !== token) return;
      if (sessionRef.current && sessionRef.current.token !== token) return;
      await clearSession();
      const replacement = sessionRef.current;
      if (replacement && replacement.token !== token) await saveSession(replacement);
    },
    [remember],
  );

  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.setUnauthorizedHandler((token) => {
      void dropIfCurrent(token);
    });

    let active = true;
    async function restore() {
      const saved = await loadSession().catch(() => null);
      if (!active) return;
      remember(saved);
      setLoading(false);

      if (saved && !(await api.isTokenValid(saved.token)) && active) {
        await dropIfCurrent(saved.token);
      }
    }
    restore();

    const subscription = AppState.addEventListener("change", (state) => {
      const token = sessionRef.current?.token;
      if (state !== "active" || !token) return;
      void api.isTokenValid(token).then((valid) => {
        if (!valid) void dropIfCurrent(token);
      });
    });

    return () => {
      active = false;
      subscription.remove();
      api.setUnauthorizedHandler(null);
    };
  }, [dropIfCurrent, remember]);

  useEffect(() => {
    if (!session?.expiresAt) return;
    const delay = session.expiresAt - Date.now();
    if (delay <= 0) {
      void dropIfCurrent(session.token);
      return;
    }
    const timer = setTimeout(() => void dropIfCurrent(session.token), delay);
    return () => clearTimeout(timer);
  }, [dropIfCurrent, session]);

  async function start(newSession: api.Session) {
    remember(newSession);
    await saveSession(newSession);
  }

  async function logOut() {
    const token = sessionRef.current?.token;
    remember(null);
    await clearSession();
    if (token) api.logOut(token).catch(() => {});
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
