/// <reference types="node" />
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

const execute = promisify(execFile);
const api = "http://127.0.0.1:8000";
const session = `map-e2e-${randomUUID()}`;
const cli = resolve(process.cwd(), "../scripts/map-cli.mjs");

async function command(value: string, wait = 20) {
  try {
    const { stdout } = await execute(process.execPath, [cli, "--api", api, "--session", session, "--wait", String(wait), ...value.split(" ")]);
    return { code: 0, stdout };
  } catch (error) {
    const failure = error as Error & { code: number; stdout: string };
    return { code: failure.code, stdout: failure.stdout };
  }
}

test("terminal controls the real compact MapLibre map and acknowledges rendered bounds", async ({ page, request, context }) => {
  test.setTimeout(180_000);
  // Give this real browser/API/CLI pair its own backend namespace. Other open
  // app windows must not satisfy its render receipts or offline assertions.
  await context.route(/^http:\/\/(?:localhost|127\.0\.0\.1):8000\/map\/sessions\/campus(?:[/?]|$)/, async (route) => {
    const url = new URL(route.request().url());
    url.pathname = url.pathname.replace("/map/sessions/campus", `/map/sessions/${session}`);
    await route.continue({ url: url.href });
  });
  page.on("pageerror", (error) => console.error(`Browser error: ${error.message}`));
  page.on("console", (message) => { if (message.type() === "error") console.error(message.text()); });
  page.on("requestfailed", (request) => console.error(`Request failed: ${request.url()} ${request.failure()?.errorText}`));
  const upstreamStyleRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("https://tiles.openfreemap.org/styles/")) upstreamStyleRequests.push(request.url());
  });
  await page.setViewportSize({ width: 342, height: 900 });
  // Fail clearly if the separately started bridge is unavailable.
  expect((await request.get(`${api}/health`)).ok()).toBeTruthy();
  const invalid = await command("/unknown Richards_Hall", 0);
  expect(invalid.code).toBe(1);
  expect(invalid.stdout).toContain("Unknown command");
  const unknown = await command("/entrances Atlantis", 0);
  expect(unknown.code).toBe(1);
  expect(unknown.stdout).toContain("No building matches");

  await page.goto("/welcome");
  await expect(async () => {
    await page.getByTestId("guest-button").click();
    await expect(page.getByTestId("campus-map")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(page.getByTestId("campus-map").locator("canvas")).toBeVisible({ timeout: 60_000 });
  const box = await page.getByTestId("campus-map").boundingBox();
  expect(box!.width).toBeGreaterThan(300);
  expect(box!.width).toBeLessThan(325);
  expect(box!.height / box!.width).toBeCloseTo(296 / 320, 1);

  const ids: string[][] = [];
  for (const name of ["Richards_Hall", "Hayden_Hall", "Hayden_Hall", "rIcHaRdS_hAlL"]) {
    const result = await command(`${name === "Hayden_Hall" ? "/enterances" : "/entrances"} ${name}`);
    if (result.code) await page.screenshot({ path: "test-results/map-command-failed.png", fullPage: true });
    expect(result.stdout, `CLI exit ${result.code}`).toContain("camera frame acknowledged");
    expect(result.code).toBe(0);
    // The map starts with the reviewed, annotation-free local style.
    // Loading an upstream style first could briefly show unowned POIs/labels.
    expect(upstreamStyleRequests).toEqual([]);
    await expect(page.getByTestId("map-selection-title")).toContainText("5 entrances");
    await expect(page.getByTestId("entrance-list").getByRole("button")).toHaveCount(5);
    const status = await (await request.get(`${api}/map/sessions/${session}`)).json();
    const proof = status.applied_clients.find((client: { renderer: string; viewport: { width: number } }) =>
      client.renderer === "web" && client.viewport.width < 325);
    expect(proof).toBeTruthy();
    expect(new Set(proof.entrance_ids).size).toBe(5);
    const [west, south, east, north] = proof.bounds;
    for (const feature of status.selection.entrances.features) {
      const [longitude, latitude] = feature.geometry.coordinates;
      expect(longitude).toBeGreaterThanOrEqual(west);
      expect(longitude).toBeLessThanOrEqual(east);
      expect(latitude).toBeGreaterThanOrEqual(south);
      expect(latitude).toBeLessThanOrEqual(north);
    }
    ids.push(proof.entrance_ids);
    if (name === "Hayden_Hall") await page.screenshot({ path: "test-results/hayden-map.png", fullPage: true });
  }
  expect(new Set([...ids[0], ...ids[1]]).size).toBe(8);
  expect(ids[0].filter((id) => ids[1].includes(id))).toHaveLength(2);
  await page.getByTestId("entrance-list").getByRole("button").first().click();
  await expect(page.getByTestId("entrance-detail")).toContainText("Step-free status: Unknown");
  await page.screenshot({ path: "test-results/richards-map.png", fullPage: true });

  // Resizing refits the actual container rather than applying desktop padding.
  await page.setViewportSize({ width: 420, height: 920 });
  const resized = await command("/entrances Hayden Hall");
  expect(resized.code, resized.stdout).toBe(0);

  // Closing the renderer must not manufacture a displayed acknowledgement.
  await page.close();
  await new Promise((done) => setTimeout(done, 5500));
  const disconnected = await command("/entrances Richards_Hall", 1);
  expect(disconnected.code).toBe(2);
  expect(disconnected.stdout).toContain("map offline");
  const queued = await (await request.get(`${api}/map/sessions/${session}`)).json();
  const reopened = await context.newPage();
  await reopened.setViewportSize({ width: 342, height: 900 });
  await reopened.goto("/welcome");
  await expect(async () => {
    await reopened.getByTestId("guest-button").click();
    await expect(reopened.getByTestId("campus-map")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(reopened.getByTestId("map-selection-title")).toContainText("Richards Hall");
  await expect.poll(async () => {
    const state = await (await request.get(`${api}/map/sessions/${session}/status?revision=${queued.revision}&epoch=${queued.epoch}`)).json();
    return state.status;
  }, { timeout: 60_000 }).toBe("applied");
  await reopened.close();
});
