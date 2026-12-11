import { expect, test, type Page } from "@playwright/test";

import { GUEST_SESSION, SESSION, USER, mockApi, mockNetworkDown } from "./mock-api";

async function submitForm(page: Page, email: string, password: string, expected: string) {
  // retry until the page has hydrated; early input is dropped
  await expect(async () => {
    await page.getByTestId("email-input").fill(email);
    await page.getByTestId("password-input").fill(password);
    await page.getByTestId("submit-button").click();
    await expect(page.getByText(expected)).toBeVisible({ timeout: 1000 });
  }).toPass();
}

test("sign in keeps you signed in after a reload, and log out ends it", async ({ page }) => {
  await mockApi(page, "/auth/login", 200, SESSION);
  await mockApi(page, "/users/me", 200, USER);
  await mockApi(page, "/auth/logout", 200, { message: "Logged out" });

  await page.goto("/sign-in", { waitUntil: "networkidle" });
  await submitForm(page, USER.email, "password123", "Campus Map");

  await page.goto("/profile", { waitUntil: "networkidle" });
  await expect(page.getByTestId("profile-user")).toHaveText(USER.email);

  await page.getByTestId("log-out-button").click();
  await expect(page.getByRole("button", { name: "Continue as Guest" })).toBeVisible();

  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "Continue as Guest" })).toBeVisible();
});

test("forgot password sends a reset link", async ({ page }) => {
  await mockApi(page, "/auth/forgot-password", 200, {
    message: "Check your email for a link to reset your password.",
  });

  await page.goto("/sign-in", { waitUntil: "networkidle" });
  await expect(async () => {
    await page.getByTestId("forgot-password-link").click();
    await expect(page.getByText("Forgot password")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(async () => {
    await page.getByTestId("email-input").fill(USER.email);
    await page.getByTestId("submit-button").click();
    await expect(page.getByTestId("reset-sent")).toBeVisible({ timeout: 1000 });
  }).toPass();
});

test("a reset link sets a new password and signs in", async ({ page }) => {
  await mockApi(page, "/auth/reset-password", 200, USER);
  await mockApi(page, "/auth/login", 200, SESSION);
  await mockApi(page, "/users/me", 200, USER);

  await page.goto("/reset-password?access_token=reset-token", { waitUntil: "networkidle" });
  await expect(async () => {
    await page.getByTestId("password-input").fill("new-password");
    await page.getByTestId("confirm-password-input").fill("new-password");
    await page.getByTestId("submit-button").click();
    await expect(page.getByText("Campus Map")).toBeVisible({ timeout: 1000 });
  }).toPass();
});

test("an expired reset link explains how to request another", async ({ page }) => {
  await page.goto("/reset-password", { waitUntil: "networkidle" });
  await expect(page.getByTestId("reset-link-error")).toContainText("invalid or has expired");
});

test("wrong password shows an error", async ({ page }) => {
  await mockApi(page, "/auth/login", 400, { detail: "Invalid login credentials" });

  await page.goto("/sign-in", { waitUntil: "networkidle" });
  await submitForm(page, USER.email, "wrong-password", "Wrong email or password.");
});

test("creating an account with a used email shows an error", async ({ page }) => {
  await mockApi(page, "/auth/register", 422, { detail: "User already registered" });

  await page.goto("/create-account", { waitUntil: "networkidle" });
  await submitForm(page, USER.email, "password123", "An account with this email already exists.");
});

test("create account needs a password of at least 6 characters", async ({ page }) => {
  await page.goto("/create-account", { waitUntil: "networkidle" });
  await submitForm(page, USER.email, "abc", "Password must be at least 6 characters");
});

test("no connection shows a network error", async ({ page }) => {
  await mockNetworkDown(page, "/auth/login");

  await page.goto("/sign-in", { waitUntil: "networkidle" });
  await submitForm(page, USER.email, "password123", "Can't reach the server.");
});

test("guest shows up as Guest on the profile tab", async ({ page }) => {
  await mockApi(page, "/auth/guest", 200, GUEST_SESSION);
  await mockApi(page, "/users/me", 200, GUEST_SESSION.user);

  await page.goto("/welcome", { waitUntil: "networkidle" });
  await expect(async () => {
    await page.getByTestId("guest-button").click();
    await expect(page.getByText("Campus Map")).toBeVisible({ timeout: 1000 });
  }).toPass();

  await page.goto("/profile", { waitUntil: "networkidle" });
  await expect(page.getByTestId("profile-user")).toHaveText("Guest");
});

test("an expired saved session goes back to the welcome screen", async ({ page }) => {
  await page.addInitScript((session) => {
    localStorage.setItem("session", JSON.stringify(session));
  }, { token: "expired-token", user: USER });
  await mockApi(page, "/users/me", 401, { detail: "Invalid or expired bearer token" });

  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "Continue as Guest" })).toBeVisible();
});
