import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { prepareMapWorker } from './prepare-map-worker.mjs';

async function fixture(action) {
  const directory = await mkdtemp(join(tmpdir(), 'forge-map-worker-test-'));
  const packageDirectory = join(directory, 'package');
  const outputDirectory = join(directory, 'public', 'vendor');
  await mkdir(join(packageDirectory, 'dist'), { recursive: true });
  await writeFile(join(packageDirectory, 'package.json'), JSON.stringify({ name: 'maplibre-gl', version: '6.16.0' }));
  try { await action({ directory, packageDirectory, outputDirectory }); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

test('copies the exact installed worker and recursive sibling ESM chunks', async () => {
  await fixture(async ({ packageDirectory, outputDirectory }) => {
    const worker = 'import { value } from "./maplibre-gl-shared.mjs"; import("./chunk.mjs"); export default value;';
    await writeFile(join(packageDirectory, 'dist', 'maplibre-gl-worker.mjs'), worker);
    await writeFile(join(packageDirectory, 'dist', 'maplibre-gl-shared.mjs'), 'export { value } from "./nested/values.mjs";');
    await mkdir(join(packageDirectory, 'dist', 'nested'));
    await writeFile(join(packageDirectory, 'dist', 'nested', 'values.mjs'), 'export const value = 42;');
    await writeFile(join(packageDirectory, 'dist', 'chunk.mjs'), 'import "./maplibre-gl-shared.mjs";');
    const result = await prepareMapWorker({ packageDirectory, outputDirectory });
    assert.equal(result.version, '6.16.0');
    assert.deepEqual(new Set(result.files), new Set(['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs', 'chunk.mjs', 'nested/values.mjs']));
    assert.equal(await readFile(join(outputDirectory, 'maplibre-gl-worker.mjs'), 'utf8'), worker);
    assert.equal(await readFile(join(outputDirectory, 'nested', 'values.mjs'), 'utf8'), 'export const value = 42;');
  });
});

test('rejects another major, missing dependencies and empty workers before publishing', async () => {
  await fixture(async ({ packageDirectory, outputDirectory }) => {
    await writeFile(join(packageDirectory, 'package.json'), JSON.stringify({ name: 'maplibre-gl', version: '5.24.0' }));
    await assert.rejects(prepareMapWorker({ packageDirectory, outputDirectory }), /Expected installed maplibre-gl 6/);
    await writeFile(join(packageDirectory, 'package.json'), JSON.stringify({ name: 'maplibre-gl', version: '6.16.0' }));
    await assert.rejects(prepareMapWorker({ packageDirectory, outputDirectory }), /Missing installed/);
    await writeFile(join(packageDirectory, 'dist', 'maplibre-gl-worker.mjs'), '');
    await assert.rejects(prepareMapWorker({ packageDirectory, outputDirectory }), /worker is empty/);
    await writeFile(join(packageDirectory, 'dist', 'maplibre-gl-worker.mjs'), 'import "./missing.mjs";');
    await assert.rejects(prepareMapWorker({ packageDirectory, outputDirectory }), /Missing installed/);
    await assert.rejects(readFile(join(outputDirectory, 'maplibre-gl-worker.mjs')), /ENOENT/);
  });
});

test('rejects worker dependency path traversal', async () => {
  await fixture(async ({ packageDirectory, outputDirectory }) => {
    await writeFile(join(packageDirectory, 'dist', 'maplibre-gl-worker.mjs'), 'import "../private.mjs";');
    await assert.rejects(prepareMapWorker({ packageDirectory, outputDirectory }), /escapes/);
  });
});
