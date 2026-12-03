import { expect, test, type Page } from "@playwright/test";

import { GUEST_SESSION, mockApi } from "./mock-api";

// A point on Centennial Common, inside the campus basemap.
const CENTENNIAL_COMMON = { latitude: 42.33735, longitude: -71.08920, accuracy: 12 };

async function openMap(page: Page) {
  // Guest sign-in goes through Supabase, so it is faked like in onboarding.spec.ts.
  await mockApi(page, "/auth/guest", 200, GUEST_SESSION);
  await page.goto("/welcome");
  await expect(async () => {
    await page.getByTestId("guest-button").click();
    await expect(page.getByTestId("campus-map")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.getByTestId("campus-map").locator("canvas")).toBeVisible({ timeout: 60_000 });
}

test("locate button shows the user's position when location is granted", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(CENTENNIAL_COMMON);
  await openMap(page);

  const locate = page.getByTestId("locate-button");
  await expect(locate).toHaveAccessibleName("Show my location");
  await locate.click();
  // The spinner clears once the first fix arrives and the camera recenters.
  await expect(locate).not.toHaveAttribute("aria-busy", "true", { timeout: 15_000 });
  await expect(page.getByTestId("location-banner")).toHaveCount(0);

  // Moving updates the dot without throwing or showing an error.
  await context.setGeolocation({ ...CENTENNIAL_COMMON, latitude: CENTENNIAL_COMMON.latitude + 0.0004 });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("location-banner")).toHaveCount(0);
});

test("denied location keeps the map on campus and explains how to turn it on", async ({ page, context }) => {
  await context.clearPermissions();
  await openMap(page);

  await page.getByTestId("locate-button").click();
  const banner = page.getByTestId("location-banner");
  await expect(banner).toBeVisible({ timeout: 15_000 });
  // Browsers never re-prompt after a denial, so web points to site settings.
  await expect(banner).toContainText("Location is blocked for this site");
  await expect(banner.getByRole("button", { name: "Allow location" })).toHaveCount(0);
  await expect(page.getByTestId("campus-map")).toBeVisible();

  await banner.getByRole("button", { name: "Dismiss location message" }).click();
  await expect(banner).toHaveCount(0);
});
