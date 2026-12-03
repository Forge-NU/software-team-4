import { expect, test, type Page } from "@playwright/test";

import { GUEST_SESSION, mockApi, mockNetworkDown } from "./mock-api";

const api = "http://127.0.0.1:8000";
// Same starting camera as CAMPUS_CENTER / zoom 16 in src/map/types.ts.
const CAMPUS_CENTER = { longitude: -71.0903, latitude: 42.3389 };
const START_ZOOM = 16;

type Located = { latitude: number | null; longitude: number | null; building_id?: number | null };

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
  await expect(page.getByTestId("campus-map").locator("canvas")).toBeVisible({ timeout: 60_000 });
}

/** Screen position of a coordinate on the starting camera (Web Mercator, 512 px tiles). */
async function pixelFor(page: Page, longitude: number, latitude: number) {
  const box = (await page.getByTestId("campus-map").boundingBox())!;
  const scale = 512 * 2 ** START_ZOOM;
  const x = (lng: number) => (lng + 180) / 360 * scale;
  const y = (lat: number) => {
    const sin = Math.sin(lat * Math.PI / 180);
    return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  };
  return {
    x: box.x + box.width / 2 + x(longitude) - x(CAMPUS_CENTER.longitude),
    y: box.y + box.height / 2 + y(latitude) - y(CAMPUS_CENTER.latitude),
  };
}

test("pin counts match the backend endpoints", async ({ page, request }) => {
  const [buildings, dining, bathrooms, events] = await Promise.all(
    ["/buildings", "/dining", "/bathrooms", "/events"].map(async (path) => {
      const response = await request.get(api + path);
      expect(response.ok()).toBeTruthy();
      return await response.json() as Located[];
    }));
  const placed = new Set(buildings.filter((b) => b.latitude !== null).map((b) => b.building_id));
  const expected = {
    building: placed.size,
    dining: dining.length,
    // /bathrooms already falls back to the building's point.
    resource: bathrooms.filter((b) => b.latitude !== null).length,
    event: events.filter((e) => placed.has(e.building_id ?? null)).length,
  };
  expect(expected.building).toBeGreaterThan(0);

  await openMap(page);
  await expect(page.getByTestId("places-loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("places-error")).toHaveCount(0);
  await expect(page.getByTestId("pin-count-building")).toHaveText(`Buildings ${expected.building}`);
  await expect(page.getByTestId("pin-count-dining")).toHaveText(`Dining ${expected.dining}`);
  await expect(page.getByTestId("pin-count-resource")).toHaveText(`Restrooms ${expected.resource}`);
  await expect(page.getByTestId("pin-count-event")).toHaveText(`Events ${expected.event}`);
});

test("tapping a pin shows its details", async ({ page, request }) => {
  const dining = await (await request.get(`${api}/dining`)).json() as
    { name: string; latitude: number; longitude: number; accepts_dining_dollars: boolean }[];
  // The westernmost dining spot has no other pin on top of it.
  const target = dining.reduce((west, place) => place.longitude < west.longitude ? place : west);

  await openMap(page);
  await expect(page.getByTestId("places-loading")).toHaveCount(0, { timeout: 15_000 });
  const detail = page.getByTestId("place-detail");
  await expect(async () => {
    const { x, y } = await pixelFor(page, target.longitude, target.latitude);
    await page.mouse.click(x, y);
    await expect(detail).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(detail).toContainText("Dining");
  await expect(detail).toContainText(target.name);
  if (target.accepts_dining_dollars) await expect(detail).toContainText("Accepts Dining Dollars");

  await detail.getByRole("button", { name: "Close place details" }).click();
  await expect(detail).toHaveCount(0);
});

test("one failing endpoint leaves the other categories on the map", async ({ page }) => {
  await mockApi(page, "/dining", 500, { detail: "boom" });
  await openMap(page);

  const error = page.getByTestId("places-error");
  await expect(error).toContainText("Couldn't load dining", { timeout: 15_000 });
  await expect(page.getByTestId("pin-count-dining")).toHaveText("Dining 0");
  await expect(page.getByTestId("pin-count-building")).not.toHaveText("Buildings 0");

  // Retry once the endpoint recovers.
  await page.unroute("**/dining");
  await error.getByRole("button", { name: "Retry" }).click();
  await expect(error).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("pin-count-dining")).not.toHaveText("Dining 0");
});

test("restrooms still show when buildings fail to load", async ({ page }) => {
  await mockApi(page, "/buildings", 500, { detail: "boom" });
  await openMap(page);

  const error = page.getByTestId("places-error");
  // Events need their building, so they fail too; restrooms come with their own coordinates.
  await expect(error).toContainText("Couldn't load buildings and events", { timeout: 15_000 });
  await expect(error).not.toContainText("restrooms");
  await expect(page.getByTestId("pin-count-resource")).not.toHaveText("Restrooms 0");
});

test("every endpoint failing shows one error with retry", async ({ page }) => {
  for (const path of ["/buildings", "/dining", "/bathrooms", "/events"]) await mockNetworkDown(page, path);
  await openMap(page);
  const error = page.getByTestId("places-error");
  await expect(error).toContainText("Couldn't load campus places", { timeout: 15_000 });
  await expect(error.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByTestId("campus-map")).toBeVisible();
});
