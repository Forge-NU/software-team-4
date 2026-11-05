import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';

import { parseOptions, runCommand } from './map-cli.mjs';

test('parses separate terminal commands and rejects unsafe/malformed options', () => {
  assert.equal(parseOptions(['/enterances', 'Hayden_Hall']).command, '/enterances Hayden_Hall');
  assert.equal(parseOptions(['--wait', '0', '/entrances', 'Richards Hall']).wait, 0);
  assert.throws(() => parseOptions(['--wait', 'NaN']));
  assert.throws(() => parseOptions(['--session', '../campus']));
  assert.throws(() => parseOptions(['--api', 'https://user:secret@example.com']));
  assert.throws(() => parseOptions(['--wait']));
});

async function withAPI(handler, action) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try { await action(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

function reply(response, body, code = 200) {
  response.writeHead(code, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

const receipt = {
  epoch: 'epoch-one', revision: 7, status: 'queued', entrance_count: 5,
  building: { id: 'BLDG_RICHARDS', name: 'Richards Hall', center: [-71.088547, 42.339264] },
  source: { fetchCompletedAt: '2026-10-28T21:46:03.554Z', inventoryVersion: 'sha256:test' },
};

test('only reports displayed after matching live renderer acknowledgement', async () => {
  const output = [];
  await withAPI((request, response) => reply(response, request.method === 'POST' ? receipt : {
    ...receipt, status: 'applied', applied_clients: [{ renderer: 'web', center: receipt.building.center, center_pixel: [160, 148], viewport: { width: 320, height: 296 } }],
  }), async (api) => {
    assert.equal(await runCommand('/entrances Richards_Hall', { api, session: 'campus', wait: 1 }, (line) => output.push(line)), 0);
  });
  assert.match(output.join('\n'), /Displayed 5 entrances.*320×296/);
  assert.match(output.join('\n'), /Target building center.*-71.088547, 42.339264/);
  assert.match(output.join('\n'), /Confirmed camera center.*-71.088547, 42.339264/);
});

test('offline receipt never claims display and returns queued exit code', async () => {
  const output = [];
  await withAPI((_request, response) => reply(response, { ...receipt, status: 'offline' }), async (api) => {
    assert.equal(await runCommand('/entrances Richards_Hall', { api, session: 'campus', wait: 0 }, (line) => output.push(line)), 2);
  });
  assert.match(output.join('\n'), /map offline/);
  assert.doesNotMatch(output.join('\n'), /Displayed/);
});

test('invalid building/API error exits one with useful message', async () => {
  const output = [];
  await withAPI((_request, response) => reply(response, { detail: { message: 'No building matches.', candidates: [{ id: 'BLDG_RICHARDS', name: 'Richards Hall' }] } }, 404), async (api) => {
    assert.equal(await runCommand('/entrances missing', { api, session: 'campus', wait: 1 }, (line) => output.push(line)), 1);
  });
  assert.match(output.join('\n'), /No building matches.*Richards Hall/);
});

test('newer revision supersedes the command without false success', async () => {
  await withAPI((request, response) => reply(response, request.method === 'POST' ? receipt : { ...receipt, status: 'superseded', current_revision: 8 }), async (api) => {
    assert.equal(await runCommand('/entrances Richards_Hall', { api, session: 'campus', wait: 1 }, () => {}), 2);
  });
});

test('rejects mismatched epoch and unacknowledged claimed display', async () => {
  for (const result of [{ ...receipt, epoch: 'restarted' }, { ...receipt, status: 'applied', applied_clients: [] }]) {
    await withAPI((request, response) => reply(response, request.method === 'POST' ? receipt : result), async (api) => {
      assert.equal(await runCommand('/entrances Richards_Hall', { api, session: 'campus', wait: 1 }, () => {}), 1);
    });
  }
});

test('does not claim display when the camera or projected building center differs', async () => {
  const valid = { renderer: 'web', center: receipt.building.center, center_pixel: [160, 148], viewport: { width: 320, height: 296 } };
  for (const client of [
    { ...valid, center: undefined },
    { ...valid, center: [-71.088767, 42.339922] },
    { ...valid, center_pixel: undefined },
    { ...valid, center_pixel: [150, 148] },
  ]) {
    const output = [];
    await withAPI((request, response) => reply(response, request.method === 'POST' ? receipt : {
      ...receipt, status: 'applied', applied_clients: [client],
    }), async (api) => {
      assert.equal(await runCommand('/enterances Richards_Hall', { api, session: 'campus', wait: 1 }, (line) => output.push(line)), 1);
    });
    assert.doesNotMatch(output.join('\n'), /Displayed/);
  }
});
