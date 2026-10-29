import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { normalizeInventory, entranceGeoJSON } from '../src/inventory.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = path.join(root, 'scripts', 'inventory.mjs');
const snapshot = path.join(root, 'data', 'snapshots', 'airtable-20261028T214603554Z.json');
const run = args => spawnSync(process.execPath, [cli, ...args], {
  cwd: root, encoding: 'utf8', env: { ...process.env, AIRTABLE_TOKEN: '' }, timeout: 10_000,
});
const readJson = async filename => JSON.parse(await readFile(filename, 'utf8'));

async function withTemp(work) {
  const temporaryRoot = path.resolve(os.tmpdir());
  const directory = await mkdtemp(path.join(temporaryRoot, 'forge-inventory-test-'));
  try { await work(directory); }
  finally {
    const target = path.resolve(directory);
    if (path.dirname(target) !== temporaryRoot || !path.basename(target).startsWith('forge-inventory-test-')) {
      throw new Error('Refusing cleanup outside the generated test directory.');
    }
    await rm(target, { recursive: true, force: true });
  }
}

test('current connected intake has five Richards, five Hayden and eight unique shared-area doors', async () => {
  const inventory = normalizeInventory(await readJson(snapshot));
  const richards = entranceGeoJSON(inventory, { buildingIds: ['BLDG_RICHARDS'] });
  const hayden = entranceGeoJSON(inventory, { buildingIds: ['BLDG_HAYDEN'] });
  const union = entranceGeoJSON(inventory, { buildingIds: ['BLDG_RICHARDS', 'BLDG_HAYDEN'] });
  assert.equal(richards.features.length, 5);
  assert.equal(hayden.features.length, 5);
  assert.equal(union.features.length, 8);
  assert.equal(new Set(union.features.map(feature => feature.id)).size, 8);
  assert.deepEqual(union.features.find(feature => feature.id === 'ENT_RICHARDS_HAYDEN_ACCESS_01')
    .geometry.coordinates, [-71.0884725, 42.3396433]);
  assert.deepEqual(union.features.find(feature => feature.id === 'ENT_HAYDEN_RICHARDS_02')
    .geometry.coordinates, [-71.0884345932, 42.3398034077]);
  assert.equal(inventory.omitted.length, 0);
});

test('query supports the requested apostrophe alias and prints only valid GeoJSON', () => {
  const result = run(['query', '--snapshot', snapshot, '--building', "Richard's Hall"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  const collection = JSON.parse(result.stdout);
  assert.equal(collection.type, 'FeatureCollection');
  assert.equal(collection.features.length, 5);
  for (const feature of collection.features) {
    assert.equal(feature.geometry.type, 'Point');
    assert.ok(feature.geometry.coordinates[0] < 0);
    assert.ok(feature.geometry.coordinates[1] > 0);
    assert.ok(feature.properties.building_ids.includes('BLDG_RICHARDS'));
  }
});

test('export publishes complete files; invalid subsequent export leaves latest unchanged', async () => {
  await withTemp(async directory => {
    const output = path.join(directory, 'exports');
    const result = run(['export', '--snapshot', snapshot, '--out', output]);
    assert.equal(result.status, 0, result.stderr);
    const receipt = JSON.parse(result.stdout);
    const latestPath = path.join(output, 'latest.json');
    const previousPointer = await readFile(latestPath, 'utf8');
    const manifest = JSON.parse(previousPointer);
    const release = path.join(output, manifest.directory);
    assert.equal(receipt.status, 'valid');
    assert.equal((await readJson(path.join(release, manifest.files.entrances))).features.length, 13);
    assert.equal((await readJson(path.join(release, manifest.files.byBuilding.BLDG_RICHARDS))).features.length, 5);
    assert.equal((await readJson(path.join(release, manifest.files.byBuilding.BLDG_HAYDEN))).features.length, 5);
    assert.equal((await readJson(path.join(release, manifest.files.validation))).byBuilding.BLDG_RICHARDS.located_count, 5);
    assert.equal((await readJson(path.join(release, manifest.files.source))).source.transport, 'codex-connector');
    const broken = await readJson(snapshot);
    const table = broken.tables.find(item => item.name === 'EntranceBuildingAccess');
    const primary = table.primaryFieldId;
    const duplicate = structuredClone(table.records[0]);
    duplicate.id = 'recZZZZZZZZZZZZZZ';
    duplicate.cellValuesByFieldId[primary] = 'EBA_BROKEN_DUPLICATE_PAIR';
    table.records.push(duplicate);
    const brokenPath = path.join(directory, 'broken.json');
    await writeFile(brokenPath, JSON.stringify(broken));
    const failure = run(['export', '--snapshot', brokenPath, '--out', output]);
    assert.equal(failure.status, 1);
    assert.match(failure.stderr, /duplicate_access_pair/);
    assert.equal(await readFile(latestPath, 'utf8'), previousPointer);
    assert.equal((await readdir(output)).length, 2);
  });
});

test('standalone sync without credentials fails explicitly and never substitutes the snapshot', async () => {
  await withTemp(async directory => {
    const result = run(['sync', '--out', path.join(directory, 'exports')]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(JSON.parse(result.stderr).code, 'AUTH_REQUIRED');
    assert.deepEqual(await readdir(directory), []);
  });
});

test('help and usage errors do not create exports', () => {
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /phase 1/);
  const invalid = run(['query', '--snapshot', snapshot, '--building', 'Richards Hall', '--live']);
  assert.equal(invalid.status, 2);
  assert.equal(JSON.parse(invalid.stderr).code, 'CLI_USAGE');
});
