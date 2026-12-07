import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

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

type Building = { building_id: number; latitude: number | null; categories: string[] };
type Dining = { accepts_dining_dollars: boolean };

/** Counts each Explore campus filter should show with everything checked, from the live endpoints. */
async function expectedCounts(request: APIRequestContext) {
  const [buildings, dining, bathrooms, events] = await Promise.all(
    ["/buildings", "/dining", "/bathrooms", "/events"].map(async (path) => {
      const response = await request.get(api + path);
      expect(response.ok()).toBeTruthy();
      return await response.json();
    })) as [Building[], Dining[], Located[], Located[]];
  const placed = buildings.filter((b) => b.latitude !== null);
  const placedIds = new Set(placed.map((b) => b.building_id));
  // A building shows under its first type, in the same order as BUILDING_TYPES in place-pins.ts.
  const typeOf = (b: Building) => ["CAT_BUILDING_RESIDENTIAL", "CAT_BUILDING_ACADEMIC", "CAT_STUDY_SPACE"]
    .find((id) => b.categories.includes(id));
  return {
    dorms: placed.filter((b) => typeOf(b) === "CAT_BUILDING_RESIDENTIAL").length,
    academic: placed.filter((b) => typeOf(b) === "CAT_BUILDING_ACADEMIC").length,
    events: events.filter((e) => placedIds.has(e.building_id ?? -1)).length,
    dining: dining.length,
    diningDollars: dining.filter((d) => d.accepts_dining_dollars).length,
    study: placed.filter((b) => typeOf(b) === "CAT_STUDY_SPACE").length,
    // /bathrooms already falls back to the building's point.
    restrooms: bathrooms.filter((b) => b.latitude !== null).length,
  };
}

const LABELS = {
  dorms: "Dormitories", academic: "Academic buildings", events: "Events", dining: "Dining",
  study: "Study spaces", restrooms: "Restrooms",
} as const;

/** The legend lists only categories with pins on the map, each with its count. */
async function expectLegend(page: Page, key: keyof typeof LABELS, count: number) {
  const item = page.getByTestId(`pin-count-${key}`);
  if (count === 0) await expect(item).toHaveCount(0);
  else await expect(item).toHaveText(`${LABELS[key]} ${count}`);
}

async function openLoadedMap(page: Page) {
  await openMap(page);
  await expect(page.getByTestId("places-loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("places-error")).toHaveCount(0);
}

test("pin counts match the backend endpoints", async ({ page, request }) => {
  const expected = await expectedCounts(request);
  expect(expected.academic + expected.dining + expected.events).toBeGreaterThan(0);
  await openLoadedMap(page);
  for (const key of Object.keys(LABELS) as (keyof typeof LABELS)[]) await expectLegend(page, key, expected[key]);
});

test("filters show and hide pins without refetching", async ({ page, request }) => {
  const expected = await expectedCounts(request);
  const dataRequests: string[] = [];
  page.on("request", (sent) => {
    if (/:8000\/(buildings|dining|bathrooms|events)$/.test(sent.url()) && sent.method() === "GET") dataRequests.push(sent.url());
  });
  await openLoadedMap(page);
  const loaded = dataRequests.length;

  await page.getByRole("checkbox", { name: "Show Events" }).click();
  await expectLegend(page, "events", 0);
  await expectLegend(page, "dining", expected.dining);
  await page.getByRole("checkbox", { name: "Show Events" }).click();
  await expectLegend(page, "events", expected.events);

  // Dining sub-filters narrow the dining pins.
  await page.getByRole("checkbox", { name: "All food & dining" }).click();
  await expectLegend(page, "dining", 0);
  await page.getByRole("checkbox", { name: "Accepts Dining Dollars" }).click();
  await expectLegend(page, "dining", expected.diningDollars);
  await page.getByRole("checkbox", { name: "All food & dining" }).click();
  await expectLegend(page, "dining", expected.dining);
  // Unchecking Dining hides every dining pin, whatever the sub-filters say.
  await page.getByRole("checkbox", { name: "Show Dining" }).click();
  await expectLegend(page, "dining", 0);

  expect(dataRequests).toHaveLength(loaded);
});

test("no categories selected shows a message", async ({ page }) => {
  await openLoadedMap(page);
  for (const label of Object.values(LABELS)) {
    const checkbox = page.getByRole("checkbox", { name: `Show ${label}` });
    if (await checkbox.isChecked()) await checkbox.click();
  }
  await expect(page.getByTestId("pin-legend")).toHaveCount(0);
  await expect(page.getByTestId("no-places")).toContainText("No categories selected");
});

test("filters stay the same after switching tabs", async ({ page }) => {
  await openLoadedMap(page);
  const events = page.getByRole("checkbox", { name: "Show Events" });
  await events.click();
  await expect(events).not.toBeChecked();
  await page.getByRole("tab", { name: /Events/ }).click();
  await page.getByRole("tab", { name: /Map/ }).click();
  await expect(page.getByRole("checkbox", { name: "Show Events" })).not.toBeChecked();
  await expectLegend(page, "events", 0);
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

  // Hiding the open place's category closes its details too.
  await expect(async () => {
    const { x, y } = await pixelFor(page, target.longitude, target.latitude);
    await page.mouse.click(x, y);
    await expect(detail).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole("checkbox", { name: "Show Dining" }).click();
  await expect(detail).toHaveCount(0);
});

test("place details show stored dining hours and close on a map background tap", async ({ page }) => {
  for (const path of ["/buildings", "/bathrooms", "/events"]) await mockApi(page, path, 200, []);
  await mockApi(page, "/dining", 200, [{
    dining_id: 1,
    name: "Test Cafe",
    building_id: 42,
    building_name: "Test Hall",
    address: "100 Test Avenue",
    latitude: CAMPUS_CENTER.latitude,
    longitude: CAMPUS_CENTER.longitude,
    accepts_husky_dollars: true,
    accepts_dining_dollars: false,
    opening_hours: [
      { day_of_week: 0, opens_at: 0, closes_at: 86400 },
      { day_of_week: 4, opens_at: 64800, closes_at: 93600 },
    ],
  }]);
  await openLoadedMap(page);

  const detail = page.getByTestId("place-detail");
  await expect(async () => {
    const { x, y } = await pixelFor(page, CAMPUS_CENTER.longitude, CAMPUS_CENTER.latitude);
    await page.mouse.click(x, y);
    await expect(detail).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  for (const text of ["Test Hall", "100 Test Avenue", "Accepts Husky Dollars",
    "Mon: Open 24 hours", "Fri: 6:00 PM to 2:00 AM (next day)"]) {
    await expect(detail).toContainText(text);
  }

  const map = (await page.getByTestId("campus-map").boundingBox())!;
  await page.mouse.click(map.x + 24, map.y + 70);
  await expect(detail).toHaveCount(0);
});

test("place details open the route page with that place filled in", async ({ page }) => {
  for (const path of ["/buildings", "/bathrooms", "/events"]) await mockApi(page, path, 200, []);
  await mockApi(page, "/dining", 200, [{
    dining_id: 1,
    name: "Test Cafe",
    building_id: 42,
    building_name: "Test Hall",
    address: "100 Test Avenue",
    latitude: CAMPUS_CENTER.latitude,
    longitude: CAMPUS_CENTER.longitude,
    accepts_husky_dollars: true,
    accepts_dining_dollars: false,
    opening_hours: [],
  }]);
  await openLoadedMap(page);

  const detail = page.getByTestId("place-detail");
  await expect(async () => {
    const { x, y } = await pixelFor(page, CAMPUS_CENTER.longitude, CAMPUS_CENTER.latitude);
    await page.mouse.click(x, y);
    await expect(detail).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });

  await detail.getByRole("button", { name: "Get directions to Test Hall" }).click();
  await expect(page.getByRole("textbox", { name: "To" })).toHaveValue("Test Hall");
});

test("one failing endpoint leaves the other categories on the map", async ({ page }) => {
  await mockApi(page, "/dining", 500, { detail: "boom" });
  await openMap(page);

  const error = page.getByTestId("places-error");
  await expect(error).toContainText("Couldn't load dining", { timeout: 15_000 });
  await expect(page.getByTestId("pin-count-dining")).toHaveCount(0);
  await expect(page.getByTestId("pin-count-events")).toBeVisible();

  // Retry once the endpoint recovers.
  await page.unroute("**/dining");
  await error.getByRole("button", { name: "Retry" }).click();
  await expect(error).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("pin-count-dining")).toBeVisible();
});

test("restrooms still show when buildings fail to load", async ({ page }) => {
  await mockApi(page, "/buildings", 500, { detail: "boom" });
  await openMap(page);

  const error = page.getByTestId("places-error");
  // Events need their building, so they fail too; restrooms come with their own coordinates.
  await expect(error).toContainText("Couldn't load buildings and events", { timeout: 15_000 });
  await expect(error).not.toContainText("restrooms");
  await expect(page.getByTestId("pin-count-restrooms")).toBeVisible();
});

test("every endpoint failing shows one error with retry", async ({ page }) => {
  for (const path of ["/buildings", "/dining", "/bathrooms", "/events"]) await mockNetworkDown(page, path);
  await openMap(page);
  const error = page.getByTestId("places-error");
  await expect(error).toContainText("Couldn't load campus places", { timeout: 15_000 });
  await expect(error.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByTestId("campus-map")).toBeVisible();
});
