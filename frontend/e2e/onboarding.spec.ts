import { expect, test } from "@playwright/test";

import { GUEST_SESSION, mockApi } from "./mock-api";

test("welcome screen shows the three buttons", async ({ page }) => {
  await page.goto("/welcome", { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create Account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue as Guest" })).toBeVisible();
});

test("HuskyNav logo shows on welcome, sign-in and create-account", async ({ page }) => {
  for (const path of ["/welcome", "/sign-in", "/create-account"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(page.getByRole("img", { name: "HuskyNav logo" })).toBeVisible();
  }
});

test("back returns to welcome from sign-in and create-account", async ({ page }) => {
  for (const path of ["/sign-in", "/create-account"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(async () => {
      await page.getByTestId("back-button").click();
      await expect(page.getByRole("button", { name: "Continue as Guest" })).toBeVisible({ timeout: 1000 });
    }).toPass();
  }
});

test("empty submit shows errors on sign-in and create-account", async ({ page }) => {
  for (const path of ["/sign-in", "/create-account"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(async () => {
      await page.getByTestId("submit-button").click();
      await expect(page.getByText("Email is required")).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(page.getByText("Password is required")).toBeVisible();
  }
});

test("malformed email shows a format error on sign-in", async ({ page }) => {
  await page.goto("/sign-in", { waitUntil: "networkidle" });
  // retry until the page has hydrated; early input is dropped
  await expect(async () => {
    await page.getByTestId("email-input").fill("jane");
    await page.getByTestId("submit-button").click();
    await expect(page.getByText("Enter a valid email")).toBeVisible({ timeout: 1000 });
  }).toPass();
});

test("opening / on a fresh load shows the welcome screen", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create Account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue as Guest" })).toBeVisible();
});

test("Continue as Guest shows the map screen", async ({ page }) => {
  await mockApi(page, "/auth/guest", 200, GUEST_SESSION);
  await page.goto("/welcome", { waitUntil: "networkidle" });
  await expect(async () => {
    await page.getByTestId("guest-button").click();
    await expect(page.getByText("Campus Map")).toBeVisible({ timeout: 1000 });
  }).toPass();
});
