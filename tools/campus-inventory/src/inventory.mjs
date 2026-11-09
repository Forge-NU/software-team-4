import { createHash } from 'node:crypto';

const TABLES = {
  Buildings: {
    primary: 'building_id',
    required: ['building_id', 'name', 'longitude', 'latitude'],
    fields: {
      building_id: 'singleLineText', name: 'singleLineText',
      longitude: 'number', latitude: 'number',
      record_state: 'singleSelect', verification_status: 'singleSelect',
    },
  },
  Entrances: {
    primary: 'entrance_id',
    required: ['entrance_id', 'name', 'longitude', 'latitude'],
    fields: {
      entrance_id: 'singleLineText', name: 'singleLineText',
      longitude: 'number', latitude: 'number',
      approach_type: 'singleSelect', step_free_status: 'singleSelect',
      entry_use: 'singleSelect', access_rule: 'singleSelect',
      operational_status: 'singleSelect', availability_note: 'multilineText',
      record_state: 'singleSelect', verification_status: 'singleSelect',
    },
  },
  EntranceBuildingAccess: {
    primary: 'entrance_building_access_id',
    required: ['entrance_building_access_id', 'entrance_id', 'building_id'],
    fields: {
      entrance_building_access_id: 'singleLineText',
      entrance_id: 'multipleRecordLinks', building_id: 'multipleRecordLinks',
      access_rule: 'singleSelect', availability_note: 'multilineText',
      record_state: 'singleSelect', verification_status: 'singleSelect',
    },
  },
};

const CHOICES = {
  approach_type: new Set(['level', 'ramp', 'steps', 'mixed']),
  step_free_status: new Set(['yes', 'no']),
  entry_use: new Set(['general', 'restricted', 'service', 'exit_only']),
  access_rule: new Set(['public', 'campus_id', 'staff_only', 'permission_required']),
  operational_status: new Set(['open', 'temporarily_closed', 'retired']),
  record_state: new Set(['template', 'draft', 'ready', 'retired']),
  verification_status: new Set(['unverified', 'user_reported', 'source_checked', 'field_verified', 'disputed']),
};

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sortedBy = (rows, key) => rows.sort((a, b) => compare(a[key], b[key]));

function empty(value) {
  return value === null || value === undefined
    || (typeof value === 'string' && /^(?:\s*|unknown|null|to be filled\b.*)$/i.test(value.trim()));
}

export class InventoryValidationError extends Error {
  constructor(issues) {
    const list = Array.isArray(issues) ? issues : [{ code: 'invalid_inventory', message: String(issues) }];
    super('Inventory validation failed: ' + list.map((issue) => issue.message).join('; '));
    this.name = 'InventoryValidationError';
    this.issues = list;
  }
}

function issue(issues, code, message, context = {}) {
  issues.push({ code, message, ...context });
}

function textCell(value, field, context, issues, required = false) {
  if (empty(value)) {
    if (required) issue(issues, 'missing_required_value', field + ' is required.', { ...context, field });
    return null;
  }
  if (typeof value !== 'string') {
    issue(issues, 'invalid_text_value', field + ' must be text.', { ...context, field });
    return null;
  }
  return value.trim();
}

function choiceCell(value, field, context, issues) {
  if (empty(value)) return null;
  let name;
  if (typeof value === 'string') name = value.trim();
  else if (object(value) && typeof value.name === 'string') {
    if (empty(value.name)) return null;
    name = value.name.trim();
  } else {
    issue(issues, 'invalid_select_value', field + ' must be a choice name or choice object with a name.', { ...context, field });
    return null;
  }
  if (!CHOICES[field]?.has(name)) {
    issue(issues, 'invalid_select_choice', field + ' contains an unsupported choice name.', { ...context, field });
    return null;
  }
  return name;
}

function coordinatePair(longitude, latitude) {
  const lonEmpty = empty(longitude);
  const latEmpty = empty(latitude);
  if (lonEmpty && latEmpty) {
    return { longitude: null, latitude: null, code: 'missing_coordinates', message: 'Both entrance coordinate values are missing.' };
  }
  if (lonEmpty || latEmpty) {
    return { longitude: null, latitude: null, code: 'partial_coordinates', message: 'Both longitude and latitude are required for a point.' };
  }
  if (typeof longitude !== 'number' || typeof latitude !== 'number'
      || !Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    return { longitude: null, latitude: null, code: 'invalid_coordinates', message: 'Coordinates must be finite numeric values.' };
  }
  if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
    return { longitude: null, latitude: null, code: 'coordinates_out_of_bounds', message: 'Coordinates are outside WGS84 longitude/latitude bounds.' };
  }
  return { longitude, latitude };
}

function prepareTable(snapshot, name, issues, recordIds) {
  const spec = TABLES[name];
  const matches = snapshot.tables.filter((table) => object(table) && table.name === name);
  if (matches.length !== 1) {
    issue(issues, matches.length ? 'duplicate_table' : 'missing_table',
      'Expected exactly one ' + name + ' table.', { table: name });
    return { records: [], fieldIds: new Map() };
  }
  const table = matches[0];
  if (!Array.isArray(table.fields) || !Array.isArray(table.records)) {
    issue(issues, 'invalid_table_shape', name + ' must contain field and record arrays.', { table: name });
    return { records: [], fieldIds: new Map() };
  }
  const fieldIds = new Map();
  const seenIds = new Set();
  for (const field of table.fields) {
    if (!object(field) || typeof field.id !== 'string' || !field.id.trim()
        || typeof field.name !== 'string' || !field.name.trim()) {
      issue(issues, 'invalid_field_schema', name + ' contains a malformed field schema.', { table: name });
      continue;
    }
    if (seenIds.has(field.id) || fieldIds.has(field.name)) {
      issue(issues, 'duplicate_field', name + ' has duplicate field IDs or names.', { table: name, field: field.name });
    }
    seenIds.add(field.id);
    fieldIds.set(field.name, field.id);
    if (spec.fields[field.name] && field.type !== spec.fields[field.name]) {
      issue(issues, 'invalid_field_type', name + '.' + field.name + ' must use ' + spec.fields[field.name] + '.',
        { table: name, field: field.name });
    }
  }
  for (const field of spec.required) {
    if (!fieldIds.has(field)) issue(issues, 'missing_field', name + '.' + field + ' is required in the schema.', { table: name, field });
  }
  if (table.primaryFieldId !== fieldIds.get(spec.primary)) {
    issue(issues, 'invalid_primary_field', name + ' primary field must be ' + spec.primary + '.', { table: name });
  }
  const records = [];
  for (const record of table.records) {
    if (!object(record) || typeof record.id !== 'string' || !record.id.trim()) {
      issue(issues, 'invalid_record', name + ' contains a record without a valid record ID.', { table: name });
      continue;
    }
    if (recordIds.has(record.id)) {
      issue(issues, 'duplicate_record_id', 'Duplicate Airtable record ID: ' + record.id + '.', { table: name, recordId: record.id });
    }
    recordIds.add(record.id);
    const values = record.fields ?? record.cellValuesByFieldId;
    if (!object(values)) {
      issue(issues, 'invalid_record_fields', 'Record fields must be an object.', { table: name, recordId: record.id });
      continue;
    }
    records.push({ id: record.id, values });
  }
  return { records, fieldIds };
}

function scalarRecord(table, record, name, issues) {
  const spec = TABLES[name];
  const context = { table: name, recordId: record.id };
  const result = {};
  for (const [field, type] of Object.entries(spec.fields)) {
    if (type === 'multipleRecordLinks' || type === 'number') continue;
    const value = record.values[table.fieldIds.get(field)];
    result[field] = type === 'singleSelect'
      ? choiceCell(value, field, context, issues)
      : textCell(value, field, context, issues, field === spec.primary || field === 'name');
  }
  return result;
}

function uniqueStableId(row, field, seen, table, recordId, issues) {
  if (row[field] === null) return;
  if (seen.has(row[field])) {
    issue(issues, 'duplicate_stable_id', 'Duplicate ' + field + ': ' + row[field] + '.', { table, recordId, field });
  }
  seen.add(row[field]);
}

function singleLink(value, field, context, issues) {
  if (!Array.isArray(value) || value.length !== 1) {
    issue(issues, 'invalid_link_cardinality', field + ' must contain exactly one linked record.', { ...context, field });
    return null;
  }
  const member = value[0];
  const id = typeof member === 'string' ? member : object(member) ? member.id : null;
  if (typeof id !== 'string' || !id.trim()) {
    issue(issues, 'invalid_link_value', field + ' must contain an Airtable record ID.', { ...context, field });
    return null;
  }
  return id;
}

function normalizedSource(source, issues) {
  if (!object(source)) {
    issue(issues, 'invalid_source', 'Snapshot source metadata is required.');
    return null;
  }
  const result = {
    service: 'airtable',
    baseId: textCell(source.baseId, 'baseId', { table: 'source' }, issues, true),
    transport: textCell(source.transport, 'transport', { table: 'source' }, issues, true),
    fetchStartedAt: textCell(source.fetchStartedAt, 'fetchStartedAt', { table: 'source' }, issues, true),
    fetchCompletedAt: textCell(source.fetchCompletedAt, 'fetchCompletedAt', { table: 'source' }, issues, true),
    atomic: false,
  };
  const instants = {};
  for (const field of ['fetchStartedAt', 'fetchCompletedAt']) {
    const value = result[field];
    if (value === null) continue; // Missing values have already produced a required-value issue.
    const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(Z|\+00:00)$/.exec(value);
    const instant = match ? Date.parse(value) : NaN;
    const canonical = match ? match[1] + '.' + (match[2] ?? '').padEnd(3, '0') + 'Z' : null;
    // Date.parse alone accepts normalized invalid calendar dates, so verify the full UTC roundtrip.
    if (!Number.isFinite(instant) || new Date(instant).toISOString() !== canonical) {
      issue(issues, 'invalid_source_timestamp', field + ' must be a valid explicit UTC ISO instant.', { table: 'source', field });
    } else {
      instants[field] = instant;
    }
  }
  if (instants.fetchStartedAt !== undefined && instants.fetchCompletedAt !== undefined
      && instants.fetchCompletedAt < instants.fetchStartedAt) {
    issue(issues, 'invalid_fetch_interval', 'fetchCompletedAt must not precede fetchStartedAt.', { table: 'source' });
  }
  return result;
}

/** Normalize a read-only Airtable snapshot, rejecting structural/relationship errors. */
export function normalizeInventory(snapshot) {
  const issues = [];
  if (!object(snapshot) || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.tables)) {
    throw new InventoryValidationError([{ code: 'invalid_snapshot', message: 'A schemaVersion 1 snapshot with a tables array is required.' }]);
  }
  const source = normalizedSource(snapshot.source, issues);
  const recordIds = new Set();
  const tables = Object.fromEntries(Object.keys(TABLES).map((name) => [name, prepareTable(snapshot, name, issues, recordIds)]));
  const buildings = [];
  const entrances = [];
  const access = [];
  const omitted = [];
  const warnings = [];
  const buildingsByRecord = new Map();
  const entrancesByRecord = new Map();

  for (const [name, output, byRecord] of [
    ['Buildings', buildings, buildingsByRecord],
    ['Entrances', entrances, entrancesByRecord],
  ]) {
    const table = tables[name];
    const primary = TABLES[name].primary;
    const stableIds = new Set();
    for (const record of table.records) {
      const row = scalarRecord(table, record, name, issues);
      uniqueStableId(row, primary, stableIds, name, record.id, issues);
      const coordinates = coordinatePair(
        record.values[table.fieldIds.get('longitude')],
        record.values[table.fieldIds.get('latitude')],
      );
      row.longitude = coordinates.longitude;
      row.latitude = coordinates.latitude;
      if (coordinates.code) {
        const notice = {
          [primary]: row[primary],
          code: coordinates.code,
          message: name === 'Buildings' ? coordinates.message.replace('entrance', 'building') : coordinates.message,
        };
        (name === 'Buildings' ? warnings : omitted).push(notice);
      }
      output.push(row);
      byRecord.set(record.id, row);
    }
  }

  const table = tables.EntranceBuildingAccess;
  const stableIds = new Set();
  const pairs = new Set();
  for (const record of table.records) {
    const context = { table: 'EntranceBuildingAccess', recordId: record.id };
    const row = scalarRecord(table, record, 'EntranceBuildingAccess', issues);
    uniqueStableId(row, 'entrance_building_access_id', stableIds, context.table, record.id, issues);
    const buildingRecordId = singleLink(record.values[table.fieldIds.get('building_id')], 'building_id', context, issues);
    const entranceRecordId = singleLink(record.values[table.fieldIds.get('entrance_id')], 'entrance_id', context, issues);
    const building = buildingsByRecord.get(buildingRecordId);
    const entrance = entrancesByRecord.get(entranceRecordId);
    if (buildingRecordId !== null && !building) {
      issue(issues, 'dangling_building_link', 'Access record refers to a building outside the snapshot.', { ...context, field: 'building_id' });
    }
    if (entranceRecordId !== null && !entrance) {
      issue(issues, 'dangling_entrance_link', 'Access record refers to an entrance outside the snapshot.', { ...context, field: 'entrance_id' });
    }
    row.building_id = building?.building_id ?? null;
    row.entrance_id = entrance?.entrance_id ?? null;
    if (row.building_id !== null && row.entrance_id !== null) {
      const pair = JSON.stringify([row.entrance_id, row.building_id]);
      if (pairs.has(pair)) issue(issues, 'duplicate_access_pair', 'An entrance/building pair is recorded more than once.', context);
      pairs.add(pair);
    }
    access.push(row);
  }
  if (issues.length) throw new InventoryValidationError(issues);

  sortedBy(buildings, 'building_id');
  sortedBy(entrances, 'entrance_id');
  sortedBy(access, 'entrance_building_access_id');
  sortedBy(omitted, 'entrance_id');
  sortedBy(warnings, 'building_id');
  const facts = {
    schemaVersion: 1, baseId: source.baseId, buildings, entrances, entrance_building_access: access,
    omitted: omitted.map(({ entrance_id, code }) => ({ entrance_id, code })),
    warnings: warnings.map(({ building_id, code }) => ({ building_id, code })),
  };
  const inventoryVersion = 'sha256:' + createHash('sha256').update(JSON.stringify(facts)).digest('hex');
  return {
    schemaVersion: 1, source, inventoryVersion,
    buildings, entrances, entrance_building_access: access, omitted, warnings,
    counts: {
      buildings: buildings.length,
      entrances: entrances.length,
      entrance_building_access: access.length,
      located_entrances: entrances.length - omitted.length,
      omitted_entrances: omitted.length,
    },
  };
}

function lookupKey(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/['\u2018\u2019\u02bc\uff07]/g, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Resolve only stable IDs and unique normalized names; do not guess fuzzy matches. */
export function resolveBuilding(inventory, query) {
  if (typeof query !== 'string' || !query.trim()) {
    throw new InventoryValidationError([{ code: 'invalid_building_query', message: 'A building name or stable ID is required.' }]);
  }
  const exactId = inventory.buildings.find((building) => building.building_id === query.trim());
  if (exactId) return exactId;
  const key = lookupKey(query);
  const matches = inventory.buildings.filter((building) => lookupKey(building.name) === key || lookupKey(building.building_id) === key);
  if (matches.length === 1) return matches[0];
  throw new InventoryValidationError([{
    code: matches.length ? 'ambiguous_building' : 'unknown_building',
    message: matches.length ? 'The building name matches multiple records; use a stable building ID.' : 'No building matches the requested name or stable ID.',
    ...(matches.length ? { candidates: matches.map((building) => ({ building_id: building.building_id, name: building.name })) } : {}),
  }]);
}

/** Export geographic entrance features; an omitted coordinate pair never creates a marker. */
export function entranceGeoJSON(inventory, { buildingIds } = {}) {
  if (buildingIds !== undefined && (!Array.isArray(buildingIds) || buildingIds.some((id) => typeof id !== 'string'))) {
    throw new InventoryValidationError([{ code: 'invalid_building_filter', message: 'buildingIds must be an array of stable building IDs.' }]);
  }
  const known = new Set(inventory.buildings.map((building) => building.building_id));
  const selected = buildingIds === undefined ? null : new Set(buildingIds);
  if (selected && [...selected].some((id) => !known.has(id))) {
    throw new InventoryValidationError([{ code: 'unknown_building', message: 'A requested building ID is not present in the inventory.' }]);
  }
  const served = new Map(inventory.entrances.map((entrance) => [entrance.entrance_id, new Set()]));
  for (const relationship of inventory.entrance_building_access) {
    served.get(relationship.entrance_id)?.add(relationship.building_id);
  }
  const features = [];
  for (const entrance of [...inventory.entrances].sort((a, b) => compare(a.entrance_id, b.entrance_id))) {
    const buildings = [...(served.get(entrance.entrance_id) ?? [])].sort(compare);
    if (selected && !buildings.some((id) => selected.has(id))) continue;
    const coordinates = coordinatePair(entrance.longitude, entrance.latitude);
    if (coordinates.code) continue;
    const { longitude, latitude, ...properties } = entrance;
    features.push({
      type: 'Feature', id: entrance.entrance_id,
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: { ...properties, building_ids: buildings },
    });
  }
  const collection = { type: 'FeatureCollection', features };
  if (features.length) {
    const longitudes = features.map((feature) => feature.geometry.coordinates[0]);
    const latitudes = features.map((feature) => feature.geometry.coordinates[1]);
    collection.bbox = [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)];
  }
  return collection;
}
