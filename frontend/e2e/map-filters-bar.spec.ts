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
  await expect(page.getByRole("checkbox", { name: "Show Events" })).toBeVisible();
  await expect(page.getByText("Explore campus")).toHaveCount(0);
});

test("tapping a chip toggles it", async ({ page }) => {
  await openMap(page);
  const events = page.getByRole("checkbox", { name: "Show Events" });
  await expect(events).toBeChecked();
  await events.click();
  await expect(events).not.toBeChecked();
  // Chips toggle independently of each other.
  await expect(page.getByRole("checkbox", { name: "Show Dining" })).toBeChecked();
  await events.click();
  await expect(events).toBeChecked();
});

test("dining sub-filters show only while Dining is on", async ({ page }) => {
  await openMap(page);
  const dining = page.getByRole("checkbox", { name: "Show Dining" });
  const subFilters = page.getByTestId("map-dining-filters");
  await expect(subFilters).toBeVisible();
  await expect(subFilters.getByRole("checkbox", { name: "Accepts Dining Dollars" })).toBeVisible();

  // The sub-row sits directly under the main row, above the map.
  const main = (await page.getByTestId("map-filter-chips").boundingBox())!;
  const sub = (await subFilters.boundingBox())!;
  const map = (await page.getByTestId("campus-map").boundingBox())!;
  expect(sub.y).toBeGreaterThanOrEqual(main.y + main.height);
  expect(sub.y + sub.height).toBeLessThanOrEqual(map.y);

  await dining.click();
  await expect(subFilters).toHaveCount(0);
  await dining.click();
  await expect(subFilters).toBeVisible();
});

test("chip rows scroll instead of overflowing a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openMap(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
