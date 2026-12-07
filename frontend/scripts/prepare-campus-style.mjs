#!/usr/bin/env node
/** Explicit maintenance command for the reviewed, pinned campus basemap.
 * Run by hand after reviewing upstream changes; never during app startup.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const UPSTREAM_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const CAMPUS_STYLE_POLICY_VERSION = 1;
const outputDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'map');
const buildingName = /(?:^|[-_])buildings?(?:[-_]|$)/i;

function isBuildingLayer(layer) {
  return buildingName.test(layer['source-layer'] ?? '') || buildingName.test(layer.id ?? '');
}

function absoluteResource(value, sourceUrl) {
  if (typeof value !== 'string' || /^[a-z][a-z\d+.-]*:/i.test(value)) return value;
  // URL resolution encodes MapLibre placeholders. Restore braces without
  // decoding other URL characters such as spaces or an encoded slash.
  return new URL(value, sourceUrl).href.replace(/%7b/gi, '{').replace(/%7d/gi, '}');
}

function resolveResources(style, sourceUrl) {
  if (typeof style.glyphs === 'string') style.glyphs = absoluteResource(style.glyphs, sourceUrl);
  if (typeof style.sprite === 'string') style.sprite = absoluteResource(style.sprite, sourceUrl);
  else if (Array.isArray(style.sprite)) {
    style.sprite = style.sprite.map((sprite) => ({ ...sprite, url: absoluteResource(sprite.url, sourceUrl) }));
  }
  for (const source of Object.values(style.sources)) {
    if (typeof source.url === 'string') source.url = absoluteResource(source.url, sourceUrl);
    if (Array.isArray(source.tiles)) source.tiles = source.tiles.map((url) => absoluteResource(url, sourceUrl));
    if (Array.isArray(source.urls)) source.urls = source.urls.map((url) => absoluteResource(url, sourceUrl));
    if (typeof source.data === 'string') source.data = absoluteResource(source.data, sourceUrl);
  }
}

/** Transform only the imported basemap, before any inventory layers are added.
 * The returned style and counts are independent copies of the upstream input.
 */
export function createCampusBaseStyle(upstream, sourceUrl = UPSTREAM_STYLE_URL) {
  if (upstream?.version !== 8 || !Array.isArray(upstream.layers) || !upstream.sources || typeof upstream.sources !== 'object') {
    throw new Error('Expected a MapLibre v8 style with sources and layers.');
  }
  if (upstream.imports?.length) throw new Error('Imported styles require review before applying the campus basemap policy.');
  const style = structuredClone(upstream);
  const buildingFill = style.layers.find((layer) => layer.type === 'fill' && isBuildingLayer(layer));
  if (!buildingFill || typeof buildingFill.source !== 'string') {
    throw new Error('No building fill source was found; review the upstream style before creating its ground-level outline.');
  }
  const outline = {
    id: 'campus-building-outlines', type: 'line', source: buildingFill.source,
    ...(buildingFill['source-layer'] ? { 'source-layer': buildingFill['source-layer'] } : {}),
    minzoom: 13,
    paint: { 'line-color': '#bac2c9', 'line-width': 0.8, 'line-opacity': 0.7 },
  };
  const counts = {
    upstreamLayers: style.layers.length, removedSymbols: 0, removedBuildingLayers: 0,
    removedOtherExtrusions: 0, addedBuildingOutlines: 1, outputLayers: 0,
  };
  const layers = [];
  for (const layer of style.layers) {
    if (layer === buildingFill) layers.push(outline);
    if (layer.type === 'symbol') counts.removedSymbols += 1;
    else if (isBuildingLayer(layer)) counts.removedBuildingLayers += 1;
    else if (layer.type === 'fill-extrusion') counts.removedOtherExtrusions += 1;
    else layers.push(layer);
  }
  style.layers = layers;
  counts.outputLayers = layers.length;
  resolveResources(style, sourceUrl);
  return { style, counts };
}

const sha256 = (content) => createHash('sha256').update(content).digest('hex');

export async function prepareCampusStyle({
  sourceUrl = UPSTREAM_STYLE_URL,
  destination = outputDirectory,
  fetchImpl = fetch,
  now = () => new Date(),
} = {}) {
  const response = await fetchImpl(sourceUrl, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Could not fetch the upstream campus style: HTTP ${response.status}.`);
  const upstreamBytes = new Uint8Array(await response.arrayBuffer());
  const { style, counts } = createCampusBaseStyle(JSON.parse(new TextDecoder().decode(upstreamBytes)), sourceUrl);
  const styleJson = `${JSON.stringify(style, null, 2)}\n`;
  const manifest = {
    schemaVersion: 1, policyVersion: CAMPUS_STYLE_POLICY_VERSION,
    source: { url: sourceUrl, fetchedAt: now().toISOString(), sha256: sha256(upstreamBytes) },
    output: { path: 'campus-base-style.json', sha256: sha256(styleJson) },
    policy: {
      annotations: 'All imported symbol layers removed; inventory annotations are added separately by the app.',
      buildings: 'Imported building layers and all extrusions removed; one thin neutral ground-level outline added.',
      geometry: 'Upstream roads, parks, water, terrain and patterns retained. Provider attribution retained by the app.',
      refresh: 'Explicit reviewed maintenance only. The app never loads the unfiltered upstream style.',
    },
    counts,
  };
  // Complete validation/serialization before changing either reviewed output.
  await mkdir(destination, { recursive: true });
  await writeFile(resolve(destination, 'campus-base-style.json'), styleJson, 'utf8');
  await writeFile(resolve(destination, 'campus-base-style.source.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const manifest = await prepareCampusStyle();
    console.log(`Prepared campus basemap: ${manifest.counts.upstreamLayers} upstream layers → ${manifest.counts.outputLayers}; ${manifest.counts.removedSymbols} symbol layers removed.`);
  } catch (error) {
    console.error(`Cannot prepare campus basemap: ${error.message}`);
    process.exitCode = 1;
  }
}
