import type { Page } from "@playwright/test";

export const USER = { id: "user-1", email: "jane@northeastern.edu", is_anonymous: false };
export const SESSION = { access_token: "token-123", user: USER };
export const GUEST_SESSION = {
  access_token: "guest-token",
  user: { id: "guest-1", email: null, is_anonymous: true },
};

// The app and the API run on different ports, so the browser needs CORS headers.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

// Fakes one backend endpoint so the tests don't need the real server or Supabase.
export async function mockApi(page: Page, path: string, status: number, body: object = {}) {
  await page.route(`**${path}`, (route) => {
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: CORS });
    }
    return route.fulfill({ status, headers: CORS, json: body });
  });
}

export async function mockNetworkDown(page: Page, path: string) {
  await page.route(`**${path}`, (route) => route.abort());
}
