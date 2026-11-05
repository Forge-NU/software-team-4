import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { MercatorCoordinate } from 'maplibre-gl';

import { fitBuildingCamera, isBuildingCentered } from '../src/map/building-camera.ts';

const inventory = JSON.parse(await readFile(new URL('../../backend/app/data/campus/inventory.json', import.meta.url), 'utf8'));
const padding = 28;
const epsilon = 1e-5;

// Use MapLibre's independent projection as the framing oracle, rather than
// comparing the camera result to another copy of the fitting formula.
function project(coordinate, camera, viewport) {
  const point = MercatorCoordinate.fromLngLat(coordinate);
  const center = MercatorCoordinate.fromLngLat(camera.center);
  const closestX = [point.x - 1, point.x, point.x + 1]
    .sort((a, b) => Math.abs(a - center.x) - Math.abs(b - center.x))[0];
  const scale = 512 * 2 ** camera.zoom;
  return [viewport.width / 2 + (closestX - center.x) * scale,
    viewport.height / 2 + (point.y - center.y) * scale];
}

function assertFraming(center, coordinates, viewport, maximumZoom = 20) {
  const camera = fitBuildingCamera(center, coordinates, viewport, padding, maximumZoom);
  assert.ok(camera);
  assert.deepEqual(camera.center, center);
  assert.ok(isBuildingCentered(project(center, camera, viewport), viewport));
  const pixels = coordinates.map((coordinate) => project(coordinate, camera, viewport));
  for (const [x, y] of pixels) {
    assert.ok(x >= padding - epsilon && x <= viewport.width - padding + epsilon, `horizontal marker clipping: ${x}`);
    assert.ok(y >= padding - epsilon && y <= viewport.height - padding + epsilon, `vertical marker clipping: ${y}`);
  }
  if (camera.zoom < maximumZoom && pixels.length) {
    const reach = Math.max(...pixels.flatMap(([x, y]) => [
      Math.abs(x - viewport.width / 2) / (viewport.width / 2 - padding),
      Math.abs(y - viewport.height / 2) / (viewport.height / 2 - padding),
    ]));
    assert.ok(Math.abs(reach - 1) < epsilon, 'framing should use the closest zoom that preserves the fixed center');
  }
  return camera;
}

test('actual Richards/Hayden building coordinates stay centered in square and rectangular viewports while all five doors fit', () => {
  for (const buildingId of ['BLDG_RICHARDS', 'BLDG_HAYDEN']) {
    const building = inventory.buildings.find((record) => record.building_id === buildingId);
    const ids = new Set(inventory.entrance_building_access.filter((link) => link.building_id === buildingId).map((link) => link.entrance_id));
    const coordinates = inventory.entrances.filter((entrance) => ids.has(entrance.entrance_id)).map((entrance) => [entrance.longitude, entrance.latitude]);
    assert.equal(coordinates.length, 5);
    const center = [building.longitude, building.latitude];
    const xs = coordinates.map(([longitude]) => longitude);
    const ys = coordinates.map(([, latitude]) => latitude);
    const doorwayMidpoint = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    assert.ok(Math.hypot(center[0] - doorwayMidpoint[0], center[1] - doorwayMidpoint[1]) > 1e-5);
    for (const viewport of [{ width: 320, height: 320 }, { width: 320, height: 296 }, { width: 560, height: 220 }, { width: 220, height: 560 }]) {
      assertFraming(center, coordinates, viewport);
    }
  }
});

test('a fixed building center handles entrances on one side and adjusts zoom when the map resizes', () => {
  const center = [-71.088547, 42.339264];
  const coordinates = [[-71.08916, 42.33995], [-71.08843, 42.33980]];
  const small = assertFraming(center, coordinates, { width: 320, height: 320 });
  const large = assertFraming(center, coordinates, { width: 640, height: 640 });
  assert.ok(large.zoom > small.zoom);
});

test('antimeridian doors use the nearest wrapped world instead of fitting almost the whole earth', () => {
  const camera = assertFraming([179.999, 0], [[-179.999, 0.0001], [179.998, -0.0001]], { width: 320, height: 296 });
  assert.ok(camera.zoom > 15);
});

test('coincident and absent entrance geometry uses bounded zoom without moving or mutating the building center', () => {
  const center = Object.freeze([-71.088547, 42.339264]);
  const coordinates = Object.freeze([center]);
  const result = fitBuildingCamera(center, coordinates, { width: 320, height: 320 });
  assert.deepEqual(result, { center: [...center], zoom: 20 });
  assert.notEqual(result.center, center);
  assert.deepEqual(fitBuildingCamera(center, [], { width: 320, height: 320 }, 28, 18), { center: [...center], zoom: 18 });
});

test('hidden/tiny viewports, polar building centers and impossible minimum-zoom framing do not produce a camera', () => {
  for (const viewport of [{ width: 0, height: 320 }, { width: 56, height: 320 }, { width: 320, height: 1 }, { width: NaN, height: 320 }]) {
    assert.equal(fitBuildingCamera([0, 0], [[0.001, 0.001]], viewport), null);
  }
  assert.equal(fitBuildingCamera([0, 90], [[0, 85]], { width: 320, height: 320 }), null);
  assert.equal(fitBuildingCamera([0, 0], [[180, 0]], { width: 320, height: 320 }), null);
  const polarEntrance = fitBuildingCamera([0, 84.8], [[0, 90]], { width: 320, height: 320 });
  assert.ok(polarEntrance && Number.isFinite(polarEntrance.zoom));
});

test('invalid WGS84 coordinates/options fail clearly and screen-center verification uses logical pixels', () => {
  for (const center of [[NaN, 0], [181, 0], [0, 91]]) {
    assert.throws(() => fitBuildingCamera(center, [], { width: 320, height: 320 }), /Building center.*WGS84/);
  }
  assert.throws(() => fitBuildingCamera([0, 0], [[0, Infinity]], { width: 320, height: 320 }), /Entrance coordinate.*WGS84/);
  assert.throws(() => fitBuildingCamera([0, 0], [], { width: 320, height: 320 }, -1), /padding.*maximum zoom/);
  assert.throws(() => fitBuildingCamera([0, 0], [], { width: 320, height: 320 }, 28, Infinity), /padding.*maximum zoom/);
  assert.equal(isBuildingCentered([160, 160], { width: 320, height: 320 }), true);
  assert.equal(isBuildingCentered([160.9, 148.5], { width: 320, height: 296 }), true);
  assert.equal(isBuildingCentered([162, 160], { width: 320, height: 320 }), false);
  assert.equal(isBuildingCentered([NaN, 160], { width: 320, height: 320 }), false);
  assert.equal(isBuildingCentered([0, 0], { width: 0, height: 0 }), false);
});
