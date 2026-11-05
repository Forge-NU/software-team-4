#!/usr/bin/env node
/** Publish the installed MapLibre 6 worker beside its relative ESM chunks.
 * Expo copies public/ into web exports; Metro must not transform these files.
 */
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const frontendDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Literal ESM links in the published distribution, including dynamic chunks. */
function relativeImports(source) {
  const imports = new Set();
  const patterns = [
    /\b(?:import|export)\s+(?:[^;]*?\s+from\s*)?['"](\.[^'"]+)['"]/g,
    /\bimport\s*\(\s*['"](\.[^'"]+)['"]/g,
    /\bnew\s+URL\(\s*['"](\.[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) imports.add(match[1].split(/[?#]/, 1)[0]);
  }
  return [...imports];
}

export async function prepareMapWorker({
  packageDirectory = dirname(require.resolve('maplibre-gl/package.json')),
  outputDirectory = resolve(frontendDirectory, 'public', 'vendor'),
} = {}) {
  const metadata = JSON.parse(await readFile(resolve(packageDirectory, 'package.json'), 'utf8'));
  if (metadata.name !== 'maplibre-gl' || !/^6\./.test(metadata.version)) {
    throw new Error(`Expected installed maplibre-gl 6.x; found ${metadata.name ?? 'unknown'} ${metadata.version ?? 'unknown'}. Run npm ci.`);
  }
  const distribution = resolve(packageDirectory, 'dist');
  const queue = [resolve(distribution, 'maplibre-gl-worker.mjs')];
  const files = new Map();
  for (let index = 0; index < queue.length; index++) {
    const sourcePath = queue[index];
    if (files.has(sourcePath)) continue;
    const targetPath = relative(distribution, sourcePath);
    if (targetPath === '..' || targetPath.startsWith(`..${sep}`) || resolve(distribution, targetPath) !== sourcePath) {
      throw new Error('MapLibre worker dependency escapes its installed distribution.');
    }
    let content;
    try { content = await readFile(sourcePath); }
    catch { throw new Error(`Missing installed MapLibre worker dependency: ${targetPath}. Run npm ci.`); }
    if (index === 0 && !content.length) throw new Error('Installed MapLibre worker is empty. Run npm ci.');
    files.set(sourcePath, targetPath);
    if (/\.(mjs|js)$/.test(sourcePath)) {
      for (const dependency of relativeImports(content.toString('utf8'))) {
        queue.push(resolve(dirname(sourcePath), dependency));
      }
    }
  }
  // Validate the complete dependency tree before writing generated assets.
  for (const [sourcePath, targetPath] of files) {
    const destination = resolve(outputDirectory, targetPath);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(sourcePath, destination);
  }
  return { version: metadata.version, files: [...files.values()].map((path) => path.split(sep).join('/')) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await prepareMapWorker();
    console.log(`Prepared MapLibre ${result.version} web worker: ${result.files.join(', ')}`);
  } catch (error) {
    console.error(`Cannot prepare MapLibre web worker: ${error.message}`);
    process.exitCode = 1;
  }
}
