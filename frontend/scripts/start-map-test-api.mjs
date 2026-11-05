#!/usr/bin/env node
/** Playwright's local API process; dependencies are installed separately. */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backend = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'backend');
const virtualPython = resolve(backend, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python = existsSync(virtualPython) ? virtualPython : process.env.FORGE_MAP_TEST_PYTHON || 'python';
console.log(`Starting map test API with ${python}. Install the pinned backend dependency subset from docs/map-cli.md first.`);
const child = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000'], {
  cwd: backend,
  stdio: 'inherit',
  windowsHide: true,
});
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { stopping = true; child.kill(signal); });
}
process.on('exit', () => { if (child.exitCode === null) child.kill(); });
child.on('error', (error) => {
  console.error(`Cannot start map test API: ${error.message}. Create backend/.venv or set FORGE_MAP_TEST_PYTHON to a Python executable with the documented dependencies.`);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  if (code && !stopping) console.error('Map test API exited. Check Python dependencies and port 8000; setup is documented in docs/map-cli.md.');
  process.exitCode = stopping ? 0 : code ?? 1;
});
