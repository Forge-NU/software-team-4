import { expect, test, type Page } from "@playwright/test";

import { GUEST_SESSION, mockApi, mockNetworkDown } from "./mock-api";

const api = "http://127.0.0.1:8000";
// Same starting camera as CAMPUS_CENTER / zoom 16 in src/map/types.ts.
const CAMPUS_CENTER = { longitude: -71.0903, latitude: 42.3389 };
const START_ZOOM = 16;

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

type Building = { building_id: number; name: string; latitude: number | null; longitude: number | null; categories: string[] };

const FILTERS = ["Dormitories", "Academic buildings", "Dining", "Study spaces", "Other"] as const;

async function openLoadedMap(page: Page) {
  await openMap(page);
  await expect(page.getByTestId("places-loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("places-error")).toHaveCount(0);
}

test("filters show and hide pins without refetching", async ({ page }) => {
  const dataRequests: string[] = [];
  page.on("request", (sent) => {
    if (/:8000\/buildings$/.test(sent.url()) && sent.method() === "GET") dataRequests.push(sent.url());
  });
  await openLoadedMap(page);
  const loaded = dataRequests.length;

  await page.getByRole("checkbox", { name: "Show Academic buildings" }).click();
  await expect(page.getByRole("checkbox", { name: "Show Academic buildings" })).not.toBeChecked();
  await page.getByRole("checkbox", { name: "Show Academic buildings" }).click();
  await expect(page.getByRole("checkbox", { name: "Show Academic buildings" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Dining halls" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "All food & dining" })).toHaveCount(0);

  expect(dataRequests).toHaveLength(loaded);
});

test("every category filter can be turned off", async ({ page }) => {
  await openLoadedMap(page);
  for (const label of FILTERS) {
    const checkbox = page.getByRole("checkbox", { name: `Show ${label}` });
    if (await checkbox.isChecked()) await checkbox.click();
    await expect(checkbox).not.toBeChecked();
  }
  await expect(page.getByText("Campus entrances")).toHaveCount(0);
  await expect(page.getByText("Waiting for an entrance selection.")).toHaveCount(0);
});

test("filters stay the same after switching tabs", async ({ page }) => {
  await openLoadedMap(page);
  const academic = page.getByRole("checkbox", { name: "Show Academic buildings" });
  await academic.click();
  await expect(academic).not.toBeChecked();
  await page.getByRole("tab", { name: /Events/ }).click();
  await page.getByRole("tab", { name: /Map/ }).click();
  await expect(page.getByRole("checkbox", { name: "Show Academic buildings" })).not.toBeChecked();
});

test("tapping a pin shows its details", async ({ page, request }) => {
  const buildings = await (await request.get(`${api}/buildings`)).json() as Building[];
  const academic = buildings.filter((building) => building.latitude !== null && building.longitude !== null
    && building.categories.includes("CAT_BUILDING_ACADEMIC"));
  const target = academic.reduce((west, place) => (place.longitude ?? 0) < (west.longitude ?? 0) ? place : west);

  await openMap(page);
  await expect(page.getByTestId("places-loading")).toHaveCount(0, { timeout: 15_000 });
  const detail = page.getByTestId("place-detail");
  await expect(async () => {
    const { x, y } = await pixelFor(page, target.longitude!, target.latitude!);
    await page.mouse.click(x, y);
    await expect(detail).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(detail).toContainText("Academic buildings");
  await expect(detail).toContainText(target.name);

  await detail.getByRole("button", { name: "Close place details" }).click();
  await expect(detail).toHaveCount(0);

  // Hiding the open place's category closes its details too.
  await expect(async () => {
    const { x, y } = await pixelFor(page, target.longitude!, target.latitude!);
    await page.mouse.click(x, y);
    await expect(detail).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole("checkbox", { name: "Show Academic buildings" }).click();
  await expect(detail).toHaveCount(0);
});

test("buildings failing shows one error with retry", async ({ page }) => {
  await mockNetworkDown(page, "/buildings");
  await openMap(page);
  const error = page.getByTestId("places-error");
  await expect(error).toContainText("Couldn't load campus places", { timeout: 15_000 });
  await expect(error.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByTestId("campus-map")).toBeVisible();
});
