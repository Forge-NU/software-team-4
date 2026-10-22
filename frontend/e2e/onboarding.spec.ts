import { expect, test } from "@playwright/test";

test("welcome screen shows the three buttons", async ({ page }) => {
  await page.goto("/welcome", { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create Account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue as Guest" })).toBeVisible();
});

test("empty submit shows errors on sign-in and create-account", async ({ page }) => {
  for (const path of ["/sign-in", "/create-account"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await page.getByTestId("submit-button").click();
    await expect(page.getByText("Email is required")).toBeVisible();
    await expect(page.getByText("Password is required")).toBeVisible();
  }
});

test("malformed email shows a format error on sign-in", async ({ page }) => {
  await page.goto("/sign-in", { waitUntil: "networkidle" });
  await page.getByTestId("email-input").fill("jane");
  await page.getByTestId("submit-button").click();
  await expect(page.getByText("Enter a valid email")).toBeVisible();
});

test("Continue as Guest lands on /", async ({ page }) => {
  await page.goto("/welcome", { waitUntil: "networkidle" });
  await page.getByTestId("guest-button").click();
  await expect(page).toHaveURL(/localhost:8081\/$/);
});
