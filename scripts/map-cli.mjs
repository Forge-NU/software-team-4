#!/usr/bin/env node
/** Separate terminal controller for the running Expo campus map. Node 22+. */
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

const HELP = `Forge map terminal (Node 22+)
  node scripts/map-cli.mjs [--api http://127.0.0.1:8000] [--session campus] [--wait 12]
  node scripts/map-cli.mjs /entrances Richards_Hall
  node scripts/map-cli.mjs /enterances Hayden_Hall --wait 15

Without a command, opens a terminal REPL. Use /help or /quit.
Exit codes: 0 applied; 2 queued/offline/timed out/superseded; 1 invalid/unavailable.
The map tab must be open, visible, connected and renderable to acknowledge display.`;

const validCenter = (value) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite)
  && value[0] >= -180 && value[0] <= 180 && Math.abs(value[1]) <= 85.05112878;

export function parseOptions(args) {
  const options = {
    api: process.env.FORGE_MAP_API_URL || 'http://127.0.0.1:8000',
    session: process.env.FORGE_MAP_SESSION || 'campus',
    wait: 12,
    command: [],
    help: false,
  };
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (['--api', '--session', '--wait'].includes(argument)) {
      const value = args[++index];
      if (value === undefined || value.startsWith('--')) throw new Error(`Missing value for ${argument}.`);
      options[argument.slice(2)] = argument === '--wait' ? Number(value) : value;
    } else if (argument.startsWith('--')) throw new Error(`Unknown option ${argument}.`);
    else options.command.push(argument);
  }
  const url = new URL(options.api);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('--api must be an HTTP(S) base URL without credentials, query or fragment.');
  }
  options.api = url.href.replace(/\/+$/, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(options.session)) throw new Error('Invalid session name.');
  if (!Number.isFinite(options.wait) || options.wait < 0 || options.wait > 300) throw new Error('--wait must be 0-300 seconds.');
  options.command = options.command.join(' ');
  return options;
}

function errorDetail(data) {
  const detail = data?.detail;
  if (typeof detail === 'string') return detail;
  if (detail?.message) {
    const candidates = detail.candidates?.map((candidate) => `${candidate.name} (${candidate.id})`).join(', ');
    return `${detail.message}${candidates ? ` Buildings: ${candidates}.` : ''}`;
  }
  return 'Map API rejected the request.';
}

async function request(url, init = {}) {
  let response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
  } catch {
    throw new Error('Map API unavailable. Check --api and start the FastAPI server.');
  }
  let data;
  try { data = await response.json(); } catch { throw new Error('Map API returned an invalid response.'); }
  if (!response.ok) throw new Error(errorDetail(data));
  return data;
}

/** A command succeeds only after the API reports a live renderer acknowledgement. */
export async function runCommand(command, options, write = console.log) {
  try {
    const endpoint = `${options.api}/map/sessions/${encodeURIComponent(options.session)}`;
    const accepted = await request(`${endpoint}/commands`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command }),
    });
    if (!accepted.epoch || !Number.isInteger(accepted.revision) || !validCenter(accepted.building?.center) || !accepted.source) {
      throw new Error('Map API returned an invalid command receipt.');
    }
    write(`Queued ${accepted.building.name}: ${accepted.entrance_count} entrances (revision ${accepted.revision}, session ${options.session}).`);
    write(`Target building center [longitude, latitude]: ${accepted.building.center.join(', ')}.`);
    write(`Snapshot ${accepted.source.fetchCompletedAt}; ${accepted.source.inventoryVersion}.`);
    let status = accepted;
    const deadline = performance.now() + options.wait * 1000;
    while (performance.now() < deadline) {
      status = await request(`${endpoint}/status?revision=${accepted.revision}&epoch=${encodeURIComponent(accepted.epoch)}`);
      if (status.epoch !== accepted.epoch || status.revision !== accepted.revision) {
        throw new Error('Map session changed while waiting; send the command again.');
      }
      if (status.status === 'applied') {
        if (!status.applied_clients?.length) throw new Error('Map API reported display without a renderer acknowledgement.');
        const client = status.applied_clients[0];
        if (!validCenter(client.center) || client.center.some((coordinate, index) => Math.abs(coordinate - accepted.building.center[index]) > 1e-7)) {
          throw new Error('Map API reported display without the requested building-centered camera.');
        }
        const viewport = client.viewport;
        const pixel = client.center_pixel;
        if (!Number.isFinite(viewport?.width) || !Number.isFinite(viewport?.height) || viewport.width <= 0 || viewport.height <= 0
          || !Array.isArray(pixel) || pixel.length !== 2 || !pixel.every(Number.isFinite)
          || Math.abs(pixel[0] - viewport.width / 2) > 1 || Math.abs(pixel[1] - viewport.height / 2) > 1) {
          throw new Error('Map API reported display without centering the building in the map viewport.');
        }
        write(`Displayed ${accepted.entrance_count} entrances in the ${client.renderer} map (${client.viewport.width}×${client.viewport.height}); camera frame acknowledged.`);
        write(`Confirmed camera center [longitude, latitude]: ${client.center.join(', ')}.`);
        return 0;
      }
      if (status.status === 'superseded') {
        write('Superseded by a newer command; this revision was not confirmed displayed.');
        return 2;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(250, Math.max(0, deadline - performance.now()))));
    }
    write(status.status === 'offline'
      ? 'Queued, map offline: no live renderable map client acknowledged it. Open the map tab; the latest selection remains available.'
      : 'Queued, display timed out: no matching camera/frame acknowledgement arrived. The latest selection remains available.');
    return 2;
  } catch (error) {
    write(`Error: ${error.message}`);
    return 1;
  }
}

async function main() {
  let options;
  try { options = parseOptions(process.argv.slice(2)); }
  catch (error) { console.error(`Error: ${error.message}`); process.exitCode = 1; return; }
  if (options.help) { console.log(HELP); return; }
  if (options.command) { process.exitCode = await runCommand(options.command, options); return; }
  console.log(HELP);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  terminal.setPrompt('forge-map> ');
  terminal.prompt();
  for await (const line of terminal) {
    const command = line.trim();
    if (['/quit', '/exit'].includes(command)) break;
    if (command === '/help') console.log(HELP);
    else if (command) await runCommand(command, options);
    terminal.prompt();
  }
  terminal.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
