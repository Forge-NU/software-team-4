import { setTimeout as sleep } from 'node:timers/promises';

const TABLE_FIELDS = {
  Buildings: {
    building_id: 'singleLineText', name: 'singleLineText',
    longitude: 'number', latitude: 'number',
    record_state: 'singleSelect', verification_status: 'singleSelect',
  },
  Entrances: {
    entrance_id: 'singleLineText', name: 'singleLineText',
    longitude: 'number', latitude: 'number',
    approach_type: 'singleSelect', step_free_status: 'singleSelect',
    entry_use: 'singleSelect', access_rule: 'singleSelect',
    operational_status: 'singleSelect', availability_note: 'multilineText',
    record_state: 'singleSelect', verification_status: 'singleSelect',
  },
  EntranceBuildingAccess: {
    entrance_building_access_id: 'singleLineText',
    entrance_id: 'multipleRecordLinks', building_id: 'multipleRecordLinks',
    access_rule: 'singleSelect', availability_note: 'multilineText',
    record_state: 'singleSelect', verification_status: 'singleSelect',
  },
};
const REQUIRED = {
  Buildings: ['building_id', 'name', 'longitude', 'latitude'],
  Entrances: ['entrance_id', 'name', 'longitude', 'latitude'],
  EntranceBuildingAccess: ['entrance_building_access_id', 'entrance_id', 'building_id'],
};
const PRIMARY = {
  Buildings: 'building_id', Entrances: 'entrance_id',
  EntranceBuildingAccess: 'entrance_building_access_id',
};
const idPattern = (prefix) => new RegExp('^' + prefix + '[A-Za-z0-9]{14}$');
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export class AirtableReadError extends Error {
  constructor(code, message, status = null) {
    super(message);
    this.name = 'AirtableReadError';
    this.code = code;
    this.status = status;
  }
}

function failSchema(message) {
  throw new AirtableReadError('INVALID_SCHEMA', message);
}

export function validateAirtableSchema(schema) {
  if (!object(schema) || schema.schemaVersion !== 1 || !idPattern('app').test(schema.baseId ?? '')) {
    failSchema('Airtable schema must have schemaVersion 1 and a valid base ID.');
  }
  if (!Array.isArray(schema.tables) || schema.tables.length !== 3) {
    failSchema('Configure exactly Buildings, Entrances, and EntranceBuildingAccess.');
  }
  const names = new Set();
  const tableIds = new Set();
  const fieldIds = new Set();
  for (const table of schema.tables) {
    if (!object(table) || !Object.hasOwn(TABLE_FIELDS, table.name) || names.has(table.name)) {
      failSchema('Airtable schema has an unsupported or repeated table.');
    }
    names.add(table.name);
    if (!idPattern('tbl').test(table.id ?? '') || tableIds.has(table.id)) {
      failSchema('Airtable schema has an invalid or repeated table ID.');
    }
    tableIds.add(table.id);
    if (!Array.isArray(table.fields) || table.fields.length > Object.keys(TABLE_FIELDS[table.name]).length) {
      failSchema('Airtable table fields must be a bounded field selection.');
    }
    const fields = new Map();
    for (const field of table.fields) {
      if (!object(field) || !idPattern('fld').test(field.id ?? '') || fieldIds.has(field.id) ||
          !Object.hasOwn(TABLE_FIELDS[table.name], field.name) || fields.has(field.name) ||
          field.type !== TABLE_FIELDS[table.name][field.name]) {
        failSchema('Airtable schema has an invalid, repeated, or unsupported field.');
      }
      fields.set(field.name, field);
      fieldIds.add(field.id);
    }
    if (REQUIRED[table.name].some((name) => !fields.has(name)) ||
        fields.get(PRIMARY[table.name])?.id !== table.primaryFieldId) {
      failSchema('Airtable schema is missing a required field or has the wrong primary field.');
    }
  }
  return {
    schemaVersion: 1,
    baseId: schema.baseId,
    tables: schema.tables.map((table) => ({
      id: table.id, name: table.name, primaryFieldId: table.primaryFieldId,
      fields: table.fields.map(({ id, name, type }) => ({ id, name, type })),
    })),
  };
}

function timestamp(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.valueOf())) throw new AirtableReadError('INVALID_CLOCK', 'The fetch clock returned an invalid date.');
  return date.toISOString();
}

function retryDelay(response, attempt, now) {
  if (response.status !== 429) return 500 * (2 ** attempt);
  const header = response.headers?.get?.('retry-after');
  let declared = 0;
  if (header) {
    const seconds = Number(header);
    declared = Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(header) - Date.parse(timestamp(now));
  }
  const delay = Math.max(30_000, Number.isFinite(declared) ? declared : 0);
  // Fail rather than retry earlier than a long server-requested wait.
  if (delay > 300_000) {
    throw new AirtableReadError('RETRY_DELAY_TOO_LONG', 'Airtable requested a retry delay longer than five minutes.', 429);
  }
  return delay;
}

function readPage(body, table) {
  if (!object(body) || !Array.isArray(body.records) || body.records.length > 100) {
    throw new AirtableReadError('INVALID_RESPONSE', 'Airtable returned an invalid records page.');
  }
  const selected = new Set(table.fields.map((field) => field.id));
  const records = body.records.map((record) => {
    if (!object(record) || !idPattern('rec').test(record.id ?? '') || !object(record.fields) ||
        Object.keys(record.fields).some((key) => !selected.has(key))) {
      throw new AirtableReadError('INVALID_RESPONSE', 'Airtable returned an invalid record or unexpected fields.');
    }
    return { id: record.id, fields: structuredClone(record.fields) };
  });
  const offset = body.offset;
  if (offset !== undefined && (typeof offset !== 'string' || offset.length === 0 || offset.length > 4096)) {
    throw new AirtableReadError('INVALID_RESPONSE', 'Airtable returned an invalid pagination cursor.');
  }
  return { records, offset };
}

/** Read only. Never writes to Airtable or persists a token. */
export async function fetchAirtableSnapshot(schema, {
  token = process.env.AIRTABLE_TOKEN,
  fetchImpl = globalThis.fetch,
  sleepImpl = sleep,
  now = () => new Date(),
  requestIntervalMs = 225,
  maxRetries = 2,
  timeoutMs = 15_000,
  onRetry = () => {},
} = {}) {
  const config = validateAirtableSchema(schema);
  if (typeof token !== 'string' || !token.trim() || /[\r\n]/.test(token)) {
    throw new AirtableReadError('AUTH_REQUIRED', 'Set AIRTABLE_TOKEN to a read-only personal access token for this base.');
  }
  if (typeof fetchImpl !== 'function' || typeof sleepImpl !== 'function' || typeof now !== 'function' ||
      typeof onRetry !== 'function' || !Number.isFinite(requestIntervalMs) || requestIntervalMs < 0 ||
      !Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 5 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new AirtableReadError('INVALID_OPTIONS', 'Invalid Airtable transport options.');
  }
  const fetchStartedAt = timestamp(now);
  let requestCount = 0;
  const tables = [];

  async function request(url, table) {
    for (let attempt = 0; ; attempt += 1) {
      if (requestCount > 0 && requestIntervalMs > 0) await sleepImpl(requestIntervalMs);
      requestCount += 1;
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token.trim(), Accept: 'application/json' },
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        // Do not include fetch errors/cause: a transport implementation can echo credentials.
        throw new AirtableReadError('NETWORK_ERROR', 'Airtable could not be reached or the request timed out.');
      }
      if (!response || typeof response.status !== 'number' || typeof response.json !== 'function') {
        throw new AirtableReadError('INVALID_RESPONSE', 'Airtable returned an invalid HTTP response.');
      }
      if (response.status >= 200 && response.status < 300) {
        try {
          return await response.json();
        } catch {
          throw new AirtableReadError('INVALID_RESPONSE', 'Airtable returned invalid JSON.');
        }
      }
      // Release the error response without decoding or logging its body.
      try { await response.body?.cancel?.(); } catch { /* body may already be closed */ }
      const retryable = response.status === 429 || response.status >= 500 && response.status <= 599;
      if (retryable && attempt < maxRetries) {
        const retryInMs = retryDelay(response, attempt, now);
        onRetry({ table: table.name, status: response.status, attempt: attempt + 1, retryInMs });
        await sleepImpl(retryInMs);
        continue;
      }
      const code = response.status === 401 || response.status === 403 ? 'ACCESS_DENIED' : 'HTTP_ERROR';
      throw new AirtableReadError(code, 'Airtable read failed with HTTP ' + response.status + '.', response.status);
    }
  }

  for (const table of config.tables) {
    const records = [];
    const seenCursors = new Set();
    let offset;
    let pages = 0;
    do {
      if (pages >= 10_000) throw new AirtableReadError('PAGE_LIMIT', 'Airtable pagination exceeded the configured safety limit.');
      pages += 1;
      const url = new URL('https://api.airtable.com/v0/' + config.baseId + '/' + table.id);
      url.searchParams.set('pageSize', '100');
      url.searchParams.set('returnFieldsByFieldId', 'true');
      for (const field of table.fields) url.searchParams.append('fields[]', field.id);
      if (offset) url.searchParams.set('offset', offset);
      const page = readPage(await request(url, table), table);
      records.push(...page.records);
      offset = page.offset;
      if (offset) {
        if (seenCursors.has(offset)) throw new AirtableReadError('PAGINATION_LOOP', 'Airtable repeated a pagination cursor.');
        seenCursors.add(offset);
      }
    } while (offset);
    tables.push({ ...table, records });
  }
  return {
    schemaVersion: 1,
    source: {
      service: 'airtable', baseId: config.baseId, transport: 'airtable-rest',
      fetchStartedAt, fetchCompletedAt: timestamp(now), atomic: false,
    },
    tables,
  };
}
