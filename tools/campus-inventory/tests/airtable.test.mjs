import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fetchAirtableSnapshot, validateAirtableSchema, AirtableReadError } from '../src/airtable.mjs';

const schema = JSON.parse(await readFile(new URL('../config/airtable-schema.json', import.meta.url), 'utf8'));
const rec = (number) => 'rec' + String(number).padStart(14, '0');
const fixedNow = () => new Date('2026-10-28T17:00:00.000Z');
const response = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});
const empty = () => response({ records: [] });
function harness(pages) {
  const requests = [];
  const waits = [];
  let index = 0;
  return {
    requests, waits,
    options: {
      token: 'test-only-token',
      now: fixedNow,
      sleepImpl: async (milliseconds) => { waits.push(milliseconds); },
      fetchImpl: async (url, options) => {
        requests.push({ url: String(url), options });
        assert.ok(index < pages.length, 'unexpected request');
        return typeof pages[index] === 'function' ? pages[index++]() : pages[index++];
      },
    },
  };
}

test('reads all configured tables, paginates, and sends GET requests with field IDs', async () => {
  const id = schema.tables[0].primaryFieldId;
  const h = harness([
    response({ records: [{ id: rec(1), fields: { [id]: 'BLDG_ONE' } }], offset: 'page-two' }),
    response({ records: [{ id: rec(2), fields: { [id]: 'BLDG_TWO' } }] }),
    empty(), empty(),
  ]);
  const before = structuredClone(schema);
  const result = await fetchAirtableSnapshot(schema, h.options);
  assert.equal(result.tables.length, 3);
  assert.equal(result.tables[0].records.length, 2);
  assert.equal(result.tables[0].records[1].fields[id], 'BLDG_TWO');
  assert.deepEqual(schema, before, 'configuration is not mutated');
  assert.equal(result.source.transport, 'airtable-rest');
  assert.equal(result.source.atomic, false);
  assert.equal(result.source.fetchStartedAt, '2026-10-28T17:00:00.000Z');
  assert.equal(result.source.fetchCompletedAt, '2026-10-28T17:00:00.000Z');
  for (const { url, options } of h.requests) {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://api.airtable.com');
    assert.equal(parsed.searchParams.get('pageSize'), '100');
    assert.equal(parsed.searchParams.get('returnFieldsByFieldId'), 'true');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer test-only-token');
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok(!url.includes('test-only-token'));
    assert.ok(parsed.searchParams.getAll('fields[]').every((field) => /^fld[A-Za-z0-9]{14}$/.test(field)));
  }
  assert.equal(new URL(h.requests[1].url).searchParams.get('offset'), 'page-two');
  assert.deepEqual(h.waits, [225, 225, 225], 'requests are paced under the per-base rate limit');
  assert.ok(!JSON.stringify(result).includes('test-only-token'));
});

test('missing credentials fail before making a request', async () => {
  let called = false;
  await assert.rejects(fetchAirtableSnapshot(schema, {
    token: '', fetchImpl: async () => { called = true; }, now: fixedNow,
  }), (error) => error instanceof AirtableReadError && error.code === 'AUTH_REQUIRED');
  assert.equal(called, false);
});

test('invalid schema cannot change the host, duplicate tables, or request unselected fields', async () => {
  for (const mutate of [
    (s) => { s.baseId = 'app/x?token=secret'; },
    (s) => { s.tables[0].id = 'https://other.invalid/'; },
    (s) => { s.tables[1].name = 'Buildings'; },
    (s) => { s.tables[0].fields[0].id = 'fld/../../secret'; },
    (s) => { s.tables[0].fields.push({ id: 'fld00000000000000', name: 'private_notes', type: 'multilineText' }); },
    (s) => { s.tables[0].fields = s.tables[0].fields.filter((f) => f.name !== 'name'); },
    (s) => { s.tables[0].primaryFieldId = s.tables[0].fields.find((f) => f.name === 'name').id; },
    (s) => { s.tables[0].fields.find((f) => f.name === 'longitude').type = 'singleLineText'; },
  ]) {
    const invalid = structuredClone(schema);
    mutate(invalid);
    await assert.rejects(fetchAirtableSnapshot(invalid, { token: 'fake', fetchImpl: async () => assert.fail('must not fetch') }),
      (error) => error.code === 'INVALID_SCHEMA');
  }
  assert.deepEqual(validateAirtableSchema(schema), schema);
});

test('429 waits at least 30 seconds and honors a longer Retry-After', async () => {
  for (const [header, expectedDelay] of [['1', 30_000], ['60', 60_000], ['Wed, 28 Oct 2026 17:01:00 GMT', 60_000]]) {
    const events = [];
    const h = harness([response({}, 429, { 'Retry-After': header }), empty(), empty(), empty()]);
    const result = await fetchAirtableSnapshot(schema, { ...h.options, onRetry: (event) => events.push(event) });
    assert.equal(result.tables.length, 3);
    assert.equal(h.waits[0], expectedDelay);
    assert.equal(h.requests.length, 4);
    assert.deepEqual(events[0], { table: 'Buildings', status: 429, attempt: 1, retryInMs: expectedDelay });
  }
});

test('long server retry delays stop rather than retry earlier', async () => {
  const h = harness([response({}, 429, { 'Retry-After': '3600' })]);
  await assert.rejects(fetchAirtableSnapshot(schema, h.options),
    (error) => error.code === 'RETRY_DELAY_TOO_LONG' && error.status === 429);
  assert.equal(h.requests.length, 1);
  assert.equal(h.waits.length, 0);
});

test('5xx retries are bounded with exponential backoff', async () => {
  const h = harness([response({}, 503), response({}, 503), response({}, 503)]);
  await assert.rejects(fetchAirtableSnapshot(schema, h.options),
    (error) => error.code === 'HTTP_ERROR' && error.status === 503);
  assert.equal(h.requests.length, 3);
  assert.deepEqual(h.waits, [500, 225, 1000, 225]);
});

test('403 is not retried and server error bodies are not printed or decoded', async () => {
  let bodyRead = false;
  const h = harness([{
    status: 403,
    headers: new Headers(),
    json: async () => { bodyRead = true; return { error: 'test-only-token' }; },
  }]);
  await assert.rejects(fetchAirtableSnapshot(schema, h.options), (error) => {
    assert.equal(error.code, 'ACCESS_DENIED');
    assert.equal(error.status, 403);
    assert.ok(!String(error.stack).includes('test-only-token'));
    return true;
  });
  assert.equal(h.requests.length, 1);
  assert.equal(bodyRead, false);
});

test('network and JSON failures are sanitized', async () => {
  const h = harness([() => { throw new Error('network failure test-only-token'); }]);
  await assert.rejects(fetchAirtableSnapshot(schema, h.options), (error) => {
    assert.equal(error.code, 'NETWORK_ERROR');
    assert.ok(!String(error.stack).includes('test-only-token'));
    assert.equal(error.cause, undefined);
    return true;
  });
  const h2 = harness([{ status: 200, json: async () => { throw new SyntaxError('test-only-token'); } }]);
  await assert.rejects(fetchAirtableSnapshot(schema, h2.options), (error) => {
    assert.equal(error.code, 'INVALID_RESPONSE');
    assert.ok(!String(error.stack).includes('test-only-token'));
    return true;
  });
});

test('malformed records/pages and unexpected fields fail without partial snapshots', async () => {
  for (const body of [
    { records: 'not-an-array' },
    { records: Array.from({ length: 101 }, () => ({ id: rec(1), fields: {} })) },
    { records: [{ id: 'not-a-record-id', fields: {} }] },
    { records: [{ id: rec(1), fields: null }] },
    { records: [{ id: rec(1), fields: [] }] },
    { records: [{ id: rec(1), fields: { private_notes: 'unexpected' } }] },
    { records: [], offset: '' },
    { records: [], offset: null },
  ]) {
    const h = harness([response(body)]);
    await assert.rejects(fetchAirtableSnapshot(schema, h.options), (error) => error.code === 'INVALID_RESPONSE');
    assert.equal(h.requests.length, 1);
  }
});

test('repeated pagination cursors abort an otherwise unbounded read', async () => {
  const h = harness([
    response({ records: [], offset: 'same-cursor' }),
    response({ records: [], offset: 'same-cursor' }),
  ]);
  await assert.rejects(fetchAirtableSnapshot(schema, h.options), (error) => error.code === 'PAGINATION_LOOP');
  assert.equal(h.requests.length, 2);
});
