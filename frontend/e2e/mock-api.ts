import type { Page } from "@playwright/test";

export const USER = { id: "user-1", email: "jane@northeastern.edu", is_anonymous: false };
export const SESSION = { access_token: "token-123", user: USER };
export const GUEST_SESSION = {
  access_token: "guest-token",
  user: { id: "guest-1", email: null, is_anonymous: true },
};

// Same development origins, methods, and headers as backend/app/main.py.
const ALLOWED_ORIGINS = ["http://localhost:8081", "http://127.0.0.1:8081"];

function corsHeaders(origin: string | undefined) {
  return {
    "Access-Control-Allow-Origin":
      origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST",
  };
}

// Fakes one backend endpoint so the tests don't need the real server or Supabase.
export async function mockApi(page: Page, path: string, status: number, body: object = {}) {
  await page.route(`**${path}`, (route) => {
    const headers = corsHeaders(route.request().headers().origin);
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers });
    }
    return route.fulfill({ status, headers, json: body });
  });
}

export async function mockNetworkDown(page: Page, path: string) {
  await page.route(`**${path}`, (route) => route.abort());
}
