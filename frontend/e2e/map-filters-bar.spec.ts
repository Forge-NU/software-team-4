import { expect, test, type Page } from "@playwright/test";

import { GUEST_SESSION, mockApi, mockNetworkDown } from "./mock-api";

async function openMap(page: Page) {
  // Without a terminal map session the camera stays on the starting view.
  await mockNetworkDown(page, "/map/sessions/**");
  // Guest sign-in goes through Supabase, so it is faked like in onboarding.spec.ts.
  await mockApi(page, "/auth/guest", 200, GUEST_SESSION);
  await page.goto("/welcome");
  await expect(async () => {
    await page.getByTestId("guest-button").click();
    await expect(page.getByTestId("campus-map")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
}

test("filter chips sit above the map", async ({ page }) => {
  await openMap(page);
  const chips = (await page.getByTestId("map-filter-chips").boundingBox())!;
  const map = (await page.getByTestId("campus-map").boundingBox())!;
  expect(chips.y + chips.height).toBeLessThanOrEqual(map.y);
  await expect(page.getByRole("checkbox", { name: "Show Academic buildings" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Show Events" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Show Restrooms" })).toHaveCount(0);
  await expect(page.getByText("Explore campus")).toHaveCount(0);
});

test("tapping a chip toggles it", async ({ page }) => {
  await openMap(page);
  const academic = page.getByRole("checkbox", { name: "Show Academic buildings" });
  await expect(academic).toBeChecked();
  await academic.click();
  await expect(academic).not.toBeChecked();
  // Chips toggle independently of each other.
  await expect(page.getByRole("checkbox", { name: "Show Dining" })).toBeChecked();
  await academic.click();
  await expect(academic).toBeChecked();
});

test("dining is one chip, like the other filters", async ({ page }) => {
  await openMap(page);
  await expect(page.getByRole("checkbox", { name: "Show Dining" })).toBeVisible();
  await expect(page.getByTestId("map-dining-filters")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Dining halls" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Accepts Dining Dollars" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "All food & dining" })).toHaveCount(0);
});

test("chip rows scroll instead of overflowing a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openMap(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
