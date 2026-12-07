import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createCampusBaseStyle, prepareCampusStyle } from './prepare-campus-style.mjs';

const fixture = () => ({
  version: 8,
  glyphs: 'https://tiles.example.test/fonts/{fontstack}/{range}.pbf',
  sprite: 'https://tiles.example.test/sprites/current',
  sources: { tiles: { type: 'vector', url: 'https://tiles.example.test/planet' } },
  layers: [
    { id: 'background', type: 'background' },
    { id: 'roads', type: 'line', source: 'tiles', 'source-layer': 'transportation' },
    { id: 'renamed-roofs', type: 'fill', source: 'tiles', 'source-layer': 'building', minzoom: 4, maxzoom: 12 },
    { id: 'building-shadow', type: 'fill', source: 'tiles', 'source-layer': 'misc', minzoom: 0 },
    { id: 'high-roofs', type: 'fill-extrusion', source: 'tiles', 'source-layer': 'building', minzoom: 18 },
    { id: 'other-extrusion', type: 'fill-extrusion', source: 'tiles', 'source-layer': 'misc' },
    { id: 'arbitrary-poi', type: 'symbol', source: 'tiles', 'source-layer': 'poi', minzoom: 19 },
    { id: 'country-names', type: 'symbol', source: 'tiles', 'source-layer': 'place', maxzoom: 4 },
    { id: 'arrow', type: 'symbol', source: 'tiles', 'source-layer': 'transportation', layout: { 'icon-image': 'arrow' } },
    { id: 'water', type: 'fill', source: 'tiles', 'source-layer': 'water' },
  ],
});

test('removes all imported annotations and building shading across zooms while retaining geographic context', () => {
  const upstream = fixture();
  const original = structuredClone(upstream);
  const { style, counts } = createCampusBaseStyle(upstream);
  assert.deepEqual(upstream, original);
  assert.deepEqual(style.layers.map((layer) => layer.id), ['background', 'roads', 'campus-building-outlines', 'water']);
  assert.equal(style.layers.some((layer) => ['symbol', 'fill-extrusion'].includes(layer.type)), false);
  const outline = style.layers.find((layer) => layer.id === 'campus-building-outlines');
  assert.equal(outline['source-layer'], 'building');
  assert.equal(outline.minzoom, 13);
  assert.equal(outline.maxzoom, undefined);
  assert.deepEqual(outline.paint, { 'line-color': '#bac2c9', 'line-width': 0.8, 'line-opacity': 0.7 });
  assert.deepEqual(counts, { upstreamLayers: 10, removedSymbols: 3, removedBuildingLayers: 3, removedOtherExtrusions: 1, addedBuildingOutlines: 1, outputLayers: 4 });
});

test('resolves relative resources while preserving absolute URLs and MapLibre placeholders exactly', () => {
  const upstream = fixture();
  upstream.glyphs = '../fonts/{fontstack}/{range}.pbf';
  upstream.sprite = [{ id: 'terrain', url: '/sprites/terrain' }];
  upstream.sources.tiles.url = '../planet';
  upstream.sources.raster = { type: 'raster', tiles: ['../raster/{z}/{x}/{y}.png'] };
  upstream.sources.geojson = { type: 'geojson', data: '../campus.geojson' };
  const { style } = createCampusBaseStyle(upstream, 'https://tiles.example.test/styles/liberty');
  assert.equal(style.glyphs, 'https://tiles.example.test/fonts/{fontstack}/{range}.pbf');
  assert.deepEqual(style.sprite, [{ id: 'terrain', url: 'https://tiles.example.test/sprites/terrain' }]);
  assert.equal(style.sources.tiles.url, 'https://tiles.example.test/planet');
  assert.deepEqual(style.sources.raster.tiles, ['https://tiles.example.test/raster/{z}/{x}/{y}.png']);
  assert.equal(style.sources.geojson.data, 'https://tiles.example.test/campus.geojson');
  assert.equal(createCampusBaseStyle(fixture()).style.glyphs, fixture().glyphs);
});

test('maintenance generation records exact input/output hashes and stops on upstream schema drift', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'forge-campus-style-'));
  const bytes = new TextEncoder().encode(JSON.stringify(fixture()));
  try {
    const manifest = await prepareCampusStyle({
      destination: directory,
      sourceUrl: 'https://tiles.example.test/styles/liberty',
      fetchImpl: async () => new Response(bytes),
      now: () => new Date('2026-10-29T22:00:00.000Z'),
    });
    const output = await readFile(join(directory, manifest.output.path));
    assert.equal(manifest.source.sha256, createHash('sha256').update(bytes).digest('hex'));
    assert.equal(manifest.output.sha256, createHash('sha256').update(output).digest('hex'));
    assert.equal(manifest.source.fetchedAt, '2026-10-29T22:00:00.000Z');
    assert.deepEqual(JSON.parse(await readFile(join(directory, 'campus-base-style.source.json'), 'utf8')), manifest);
    await assert.rejects(prepareCampusStyle({ destination: directory, fetchImpl: async () => new Response('{"version":8,"sources":{},"layers":[]}') }), /No building fill source/);
    assert.deepEqual(await readFile(join(directory, manifest.output.path)), output);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('pinned campus style has only the app-owned building outline and no imported symbols or extrusions', async () => {
  const styleUrl = new URL('../src/map/campus-base-style.json', import.meta.url);
  const sourceUrl = new URL('../src/map/campus-base-style.source.json', import.meta.url);
  const bytes = await readFile(styleUrl);
  const style = JSON.parse(bytes);
  const manifest = JSON.parse(await readFile(sourceUrl, 'utf8'));
  assert.equal(manifest.output.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(style.layers.some((layer) => layer.type === 'symbol' || layer.type === 'fill-extrusion'), false);
  assert.deepEqual(style.layers.filter((layer) => layer['source-layer'] === 'building').map((layer) => layer.id), ['campus-building-outlines']);
  assert.equal(style.layers.some((layer) => layer['source-layer'] === 'transportation'), true);
  assert.equal(style.layers.some((layer) => layer['source-layer'] === 'water'), true);
  assert.equal(style.layers.length, manifest.counts.outputLayers);
});
