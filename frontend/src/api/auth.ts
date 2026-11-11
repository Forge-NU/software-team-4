import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";

const API_PORT = 8000;

// localhost is the development machine only for web and the iOS simulator.
// An Android emulator reaches it through 10.0.2.2, and a phone reaches it
// through the same host Metro is using. EXPO_PUBLIC_API_URL overrides this.
function defaultApiUrl() {
  const configured = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  if (configured) return configured;

  if (Platform.OS === "web") {
    if (typeof window !== "undefined") {
      return `${window.location.protocol}//${window.location.hostname}:${API_PORT}`;
    }
    return `http://localhost:${API_PORT}`;
  }

  if (Platform.OS === "android" && !Device.isDevice) {
    return `http://10.0.2.2:${API_PORT}`;
  }

  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  if (host && host !== "localhost" && host !== "127.0.0.1") {
    return `http://${host}:${API_PORT}`;
  }
  return `http://localhost:${API_PORT}`;
}

const API_URL = defaultApiUrl();

// The map uses the same host as auth unless a map-specific URL is set.
// The iOS simulator and web can reach the API on this machine; a phone uses
// the Metro host, and EXPO_PUBLIC_MAP_API_URL overrides both.
export function apiBaseUrl() {
  const mapOverride = process.env.EXPO_PUBLIC_MAP_API_URL?.replace(/\/$/, "");
  if (mapOverride) return mapOverride;
  return defaultApiUrl();
}

export type User = {
  id: string;
  email: string | null;
  is_anonymous: boolean;
};

export type Session = {
  token: string;
  expiresAt?: number;
  user: User;
};

// The message is shown on screen, so keep it friendly.
export class AuthError extends Error {}

const NETWORK_ERROR = "Can't reach the server. Check your connection and try again.";
const SERVER_ERROR = "Something went wrong on our end. Try again in a bit.";
const CONFIRM_EMAIL = "Check your email to confirm your account, then sign in.";
const MISSING_ACCOUNT = "The server didn't return an account. Try again.";

type UnauthorizedHandler = (token: string) => void;
let onUnauthorized: UnauthorizedHandler | null = null;

// Session state registers this so a 401 from any later call can sign that token out.
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler;
}

type RequestOptions = {
  method?: "GET" | "POST";
  body?: object;
  token?: string;
};

export async function request(path: string, options: RequestOptions = {}) {
  const { method = "GET", body, token } = options;
  const headers: Record<string, string> = {};
  if (method === "POST") headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AuthError(NETWORK_ERROR);
  }

  if (response.status === 401 && token) onUnauthorized?.(token);

  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

function post(path: string, body?: object, token?: string) {
  return request(path, { method: "POST", body, token });
}

// FastAPI puts a string in `detail` for our own errors and a list for validation errors.
function errorMessage(status: number, detail: unknown) {
  if (status >= 500) return SERVER_ERROR;
  if (typeof detail === "string") return detail;
  return "Check your email and password and try again.";
}

function emailNotConfirmed(detail: unknown) {
  return typeof detail === "string" && /email not confirmed/i.test(detail);
}

function toSession(data: {
  access_token?: string | null;
  expires_in?: number | null;
  user?: { id?: string; email?: string | null; is_anonymous?: boolean } | null;
}): Session {
  if (!data.access_token) throw new AuthError(CONFIRM_EMAIL);
  if (!data.user?.id) throw new AuthError(MISSING_ACCOUNT);
  return {
    token: data.access_token,
    expiresAt:
      typeof data.expires_in === "number" ? Date.now() + data.expires_in * 1000 : undefined,
    user: {
      id: data.user.id,
      email: data.user.email ?? null,
      is_anonymous: data.user.is_anonymous ?? false,
    },
  };
}

export async function signIn(email: string, password: string) {
  const { status, data } = await post("/auth/login", { email, password });
  if (emailNotConfirmed(data.detail)) throw new AuthError(CONFIRM_EMAIL);
  if (status === 400 || status === 401) throw new AuthError("Wrong email or password.");
  if (status !== 200) throw new AuthError(errorMessage(status, data.detail));
  return toSession(data);
}

export async function createAccount(email: string, password: string) {
  const { status, data } = await post("/auth/register", { email, password });
  if (typeof data.detail === "string" && data.detail.includes("already registered")) {
    throw new AuthError("An account with this email already exists.");
  }
  if (status !== 200) throw new AuthError(errorMessage(status, data.detail));
  return toSession(data);
}

export async function continueAsGuest() {
  const { status, data } = await post("/auth/guest");
  if (status !== 200) throw new AuthError(errorMessage(status, data.detail));
  return toSession(data);
}

export async function logOut(token: string) {
  await post("/auth/logout", undefined, token);
}

// A 401 or a request that never reaches the server both mean this token can't be used.
export async function isTokenValid(token: string) {
  try {
    const { status } = await request("/users/me", { token });
    return status !== 401;
  } catch {
    return false;
  }
}
