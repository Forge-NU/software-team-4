#!/usr/bin/env node
import { readFile, writeFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeInventory, resolveBuilding, entranceGeoJSON } from '../src/inventory.mjs';
import { fetchAirtableSnapshot } from '../src/airtable.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const defaultSchema = path.join(projectRoot, 'config', 'airtable-schema.json');
const defaultOut = path.join(projectRoot, 'data', 'exports');
const help = `Forge campus inventory — phase 1 (read-only)

  node scripts/inventory.mjs validate --snapshot FILE
  node scripts/inventory.mjs export --snapshot FILE [--out DIRECTORY]
  node scripts/inventory.mjs query --snapshot FILE --building "Richards Hall"
  node scripts/inventory.mjs sync [--schema FILE] [--out DIRECTORY]

validate   Check schema, IDs, relationships and coordinates; print a report.
export     Write an immutable inventory/GeoJSON release and update latest.json.
query      Print the building's entrance FeatureCollection to stdout.
sync       Fresh GET-only Airtable REST read; validate and export on success.

sync needs AIRTABLE_TOKEN with records-read access to the configured base.
Snapshot commands use only the explicitly supplied, timestamped local capture.
No command modifies Airtable, opens QGIS, or displays a browser map.
`;

function usageError(message) {
  return Object.assign(new Error(message), { code: 'CLI_USAGE' });
}

function parseArgs(argv) {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) return { help: true };
  const [command, ...rest] = argv;
  const allowed = {
    validate: new Set(['--snapshot']),
    export: new Set(['--snapshot', '--out']),
    query: new Set(['--snapshot', '--building']),
    sync: new Set(['--schema', '--out']),
  };
  if (!allowed[command]) throw usageError(`Unknown command: ${command}. Use --help.`);
  const args = { command };
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    if (!allowed[command].has(flag)) throw usageError(`Unsupported option for ${command}: ${flag}`);
    if (Object.hasOwn(args, flag.slice(2))) throw usageError(`Repeated option: ${flag}`);
    const value = rest[index + 1];
    if (!value || value.startsWith('--')) throw usageError(`Missing value for ${flag}`);
    args[flag.slice(2)] = value;
  }
  if (command !== 'sync' && !args.snapshot) throw usageError(`${command} requires --snapshot FILE.`);
  if (command === 'query' && !args.building) throw usageError('query requires --building NAME_OR_ID.');
  return args;
}

async function readJson(filename) {
  let text;
  try { text = await readFile(filename, 'utf8'); }
  catch (error) { throw new Error(`Cannot read ${path.resolve(filename)} (${error.code ?? 'read error'}).`); }
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error(`Invalid JSON in ${path.resolve(filename)}.`); }
}

function validationReport(inventory) {
  const byBuilding = {};
  for (const building of inventory.buildings) {
    const ids = new Set(inventory.entrance_building_access
      .filter(link => link.building_id === building.building_id).map(link => link.entrance_id));
    const featureCount = entranceGeoJSON(inventory, { buildingIds: [building.building_id] }).features.length;
    byBuilding[building.building_id] = {
      name: building.name,
      entrance_count: ids.size,
      located_count: featureCount,
      omitted_count: ids.size - featureCount,
    };
  }
  return {
    schemaVersion: 1,
    status: inventory.omitted.length || inventory.warnings?.length ? 'valid_with_omissions' : 'valid',
    inventoryVersion: inventory.inventoryVersion,
    source: inventory.source,
    counts: inventory.counts,
    byBuilding,
    omitted: inventory.omitted,
    warnings: inventory.warnings ?? [],
    scope: 'Inventory validation only; no field verification, route graph or access certification.',
  };
}

const jsonText = value => `${JSON.stringify(value, null, 2)}\n`;

async function writeJsonAtomic(filename, value) {
  const temporary = path.join(path.dirname(filename), `.latest-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, jsonText(value), { flag: 'wx' });
    await rename(temporary, filename);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

async function publishExport(snapshot, inventory, outputDirectory) {
  const root = path.resolve(outputDirectory);
  await mkdir(root, { recursive: true });
  const stage = await mkdtemp(path.join(root, '.inventory-'));
  const stamp = new Date().toISOString().replace(/[-:.]/g, '');
  const releaseName = `${stamp}-${inventory.inventoryVersion.slice(-12)}-${randomUUID().slice(0, 8)}`;
  const releaseDirectory = path.join(root, releaseName);
  const files = {
    inventory: 'inventory.json', entrances: 'entrances.geojson',
    validation: 'validation.json', source: 'source-snapshot.json', byBuilding: {},
  };
  try {
    await mkdir(path.join(stage, 'by-building'));
    await writeFile(path.join(stage, files.inventory), jsonText(inventory), { flag: 'wx' });
    await writeFile(path.join(stage, files.entrances), jsonText(entranceGeoJSON(inventory)), { flag: 'wx' });
    await writeFile(path.join(stage, files.validation), jsonText(validationReport(inventory)), { flag: 'wx' });
    await writeFile(path.join(stage, files.source), jsonText(snapshot), { flag: 'wx' });
    for (const building of inventory.buildings) {
      const filename = `by-building/building-${encodeURIComponent(building.building_id)}.geojson`;
      files.byBuilding[building.building_id] = filename;
      await writeFile(path.join(stage, filename), jsonText(entranceGeoJSON(inventory, {
        buildingIds: [building.building_id],
      })), { flag: 'wx' });
    }
    const manifest = {
      schemaVersion: 1, inventoryVersion: inventory.inventoryVersion,
      source: inventory.source, counts: inventory.counts, files,
    };
    await writeFile(path.join(stage, 'manifest.json'), jsonText(manifest), { flag: 'wx' });
    await rename(stage, releaseDirectory);
    await writeJsonAtomic(path.join(root, 'latest.json'), { ...manifest, directory: releaseName });
    return {
      ...validationReport(inventory), releaseDirectory,
      inventoryPath: path.join(releaseDirectory, files.inventory),
      entrancesPath: path.join(releaseDirectory, files.entrances),
      reportPath: path.join(releaseDirectory, files.validation),
      snapshotPath: path.join(releaseDirectory, files.source),
      latestPath: path.join(root, 'latest.json'),
    };
  } catch (error) {
    // This path is generated by mkdtemp inside the explicit output directory.
    const resolvedStage = path.resolve(stage);
    if (path.dirname(resolvedStage) === root && path.basename(resolvedStage).startsWith('.inventory-')) {
      await rm(resolvedStage, { recursive: true, force: true }).catch(() => {});
    }
    throw error;
  }
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) { process.stdout.write(help); return; }
  const snapshot = args.command === 'sync'
    ? await fetchAirtableSnapshot(await readJson(args.schema ?? defaultSchema), {
      onRetry: info => process.stderr.write(`Airtable read retry: ${JSON.stringify(info)}\n`),
    })
    : await readJson(args.snapshot);
  const inventory = normalizeInventory(snapshot);
  if (args.command === 'query') {
    const building = resolveBuilding(inventory, args.building);
    process.stdout.write(jsonText(entranceGeoJSON(inventory, { buildingIds: [building.building_id] })));
    return;
  }
  const result = args.command === 'validate'
    ? validationReport(inventory)
    : await publishExport(snapshot, inventory, args.out ?? defaultOut);
  process.stdout.write(jsonText(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => {
    const details = Array.isArray(error.issues) ? { issues: error.issues } : {};
    process.stderr.write(jsonText({ error: error.message, code: error.code ?? 'INVENTORY_ERROR', ...details }));
    process.exitCode = error.code === 'CLI_USAGE' ? 2 : 1;
  });
}
