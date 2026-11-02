const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000";

export type User = {
  id: string;
  email: string | null;
  is_anonymous: boolean;
};

export type Session = {
  token: string;
  user: User;
};

// The message is shown on screen, so keep it friendly.
export class AuthError extends Error {}

const NETWORK_ERROR = "Can't reach the server. Check your connection and try again.";
const SERVER_ERROR = "Something went wrong on our end. Try again in a bit.";

async function post(path: string, body?: object, token?: string) {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new AuthError(NETWORK_ERROR);
  }
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

// FastAPI puts a string in `detail` for our own errors and a list for validation errors.
function errorMessage(status: number, detail: unknown) {
  if (status >= 500) return SERVER_ERROR;
  if (typeof detail === "string") return detail;
  return "Check your email and password and try again.";
}

function toSession(data: { access_token: string; user: User }): Session {
  return {
    token: data.access_token,
    user: {
      id: data.user.id,
      email: data.user.email ?? null,
      is_anonymous: data.user.is_anonymous ?? false,
    },
  };
}

export async function signIn(email: string, password: string) {
  const { status, data } = await post("/auth/login", { email, password });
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
  // Supabase skips the token when email confirmation is turned on.
  if (!data.access_token) {
    throw new AuthError("Check your email to confirm your account, then sign in.");
  }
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

// Only a 401 means the token is bad. If we can't reach the server we assume it's still fine.
export async function isTokenValid(token: string) {
  try {
    const response = await fetch(`${API_URL}/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return response.status !== 401;
  } catch {
    return true;
  }
}
