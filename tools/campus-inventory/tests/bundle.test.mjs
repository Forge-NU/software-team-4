import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { normalizeInventory, entranceGeoJSON, InventoryValidationError } from '../src/inventory.mjs';

const bundle = new URL('../../../backend/app/data/campus/', import.meta.url);
const snapshotPath = new URL('../data/snapshots/airtable-20261028T214603554Z.json', import.meta.url);
const readJson = async url => JSON.parse(await readFile(url, 'utf8'));

test('portable bundle matches the validated corrected snapshot and records its actual freshness', async () => {
  const manifest = await readJson(new URL('manifest.json', bundle));
  const inventory = await readJson(new URL('inventory.json', bundle));
  const capture = await readJson(snapshotPath);
  const buildings = capture.tables.find(({ name }) => name === 'Buildings');
  const fields = Object.fromEntries(buildings.fields.map(({ name, id }) => [name, id]));
  const { centers } = manifest.provenance.buildingCenterCorrection;
  for (const { cellValuesByFieldId: cells } of buildings.records) {
    const center = centers[cells[fields.building_id]];
    if (center) [cells[fields.longitude], cells[fields.latitude]] = center;
  }
  const normalized = normalizeInventory(capture);
  assert.deepEqual(inventory, normalized);
  assert.equal(manifest.inventoryVersion, inventory.inventoryVersion);
  assert.equal(manifest.source.fetchCompletedAt, '2026-10-28T21:46:03.554Z');
  assert.equal(manifest.readCheck.fullCaptureValid, false);
  for (const entry of Object.values(manifest.files)) {
    const content = await readFile(new URL(entry.path, bundle));
    assert.equal(createHash('sha256').update(content).digest('hex'), entry.sha256, entry.path);
  }
  const union = entranceGeoJSON(inventory, { buildingIds: ['BLDG_RICHARDS', 'BLDG_HAYDEN'] });
  assert.equal(union.features.length, 8);
  assert.equal(union.features.filter(feature => feature.properties.approach_type === 'steps').length, 7);
  assert.equal(union.features.filter(feature => feature.properties.approach_type === 'ramp').length, 1);
});

test('new blank Buildings rows block publication instead of being silently skipped', async () => {
  const snapshot = await readJson(snapshotPath);
  snapshot.tables.find(table => table.name === 'Buildings').records.push({
    id: 'recyrrWfFN44KOKB0', cellValuesByFieldId: {},
  });
  assert.throws(() => normalizeInventory(snapshot), error => {
    assert.ok(error instanceof InventoryValidationError);
    assert.ok(error.issues.some(issue => issue.field === 'building_id' && issue.code === 'missing_required_value'));
    return true;
  });
});

test('geometry preserves blank doorway assignments and excludes the ramp illustration from routing', async () => {
  const approaches = await readJson(new URL('approaches.geojson', bundle));
  const illustrations = await readJson(new URL('illustrations.geojson', bundle));
  const surface = await readJson(new URL('surface-ways.geojson', bundle));
  assert.equal(approaches.features.length, 5);
  assert.ok(approaches.features.every(feature => feature.properties.to_entrance_id === null));
  assert.equal(illustrations.features.length, 1);
  assert.equal(illustrations.features[0].properties.entrance_id, null);
  assert.equal(illustrations.features[0].properties.routable, false);
  assert.equal(surface.features.length, 44);
});
