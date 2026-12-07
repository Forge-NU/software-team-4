import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeInventory,
  resolveBuilding,
  entranceGeoJSON,
  InventoryValidationError,
} from '../src/inventory.mjs';

const id = (prefix, number) => prefix + String(number).padStart(14, '0');

function makeTable(name, number, definitions, primaryName) {
  const fields = definitions.map(([fieldName, type], index) => ({
    id: id('fld', number * 100 + index + 1),
    name: fieldName,
    type,
  }));
  return {
    id: id('tbl', number),
    name,
    primaryFieldId: fields.find(field => field.name === primaryName).id,
    fields,
    records: [],
  };
}

function fieldId(table, name) {
  return table.fields.find(field => field.name === name).id;
}

function rawRecord(table, number, values, connector = false) {
  return {
    id: id('rec', number),
    [connector ? 'cellValuesByFieldId' : 'fields']: Object.fromEntries(
      Object.entries(values).map(([name, value]) => [fieldId(table, name), value]),
    ),
  };
}

function cells(record) {
  return record.fields ?? record.cellValuesByFieldId;
}

function fixture() {
  const buildings = makeTable('Buildings', 1, [
    ['building_id', 'singleLineText'],
    ['name', 'singleLineText'],
    ['longitude', 'number'],
    ['latitude', 'number'],
    ['record_state', 'singleSelect'],
    ['verification_status', 'singleSelect'],
  ], 'building_id');
  const entrances = makeTable('Entrances', 2, [
    ['entrance_id', 'singleLineText'],
    ['name', 'singleLineText'],
    ['longitude', 'number'],
    ['latitude', 'number'],
    ['approach_type', 'singleSelect'],
    ['step_free_status', 'singleSelect'],
    ['entry_use', 'singleSelect'],
    ['access_rule', 'singleSelect'],
    ['operational_status', 'singleSelect'],
    ['availability_note', 'multilineText'],
    ['record_state', 'singleSelect'],
    ['verification_status', 'singleSelect'],
  ], 'entrance_id');
  const access = makeTable('EntranceBuildingAccess', 3, [
    ['entrance_building_access_id', 'singleLineText'],
    ['entrance_id', 'multipleRecordLinks'],
    ['building_id', 'multipleRecordLinks'],
    ['access_rule', 'singleSelect'],
    ['availability_note', 'multilineText'],
    ['record_state', 'singleSelect'],
    ['verification_status', 'singleSelect'],
  ], 'entrance_building_access_id');

  buildings.records = [
    rawRecord(buildings, 1, {
      building_id: 'BLDG_RICHARDS', name: 'Richards Hall',
      longitude: -71.088547, latitude: 42.339264,
      record_state: 'draft', verification_status: 'user_reported',
    }),
    rawRecord(buildings, 2, {
      building_id: 'BLDG_HAYDEN', name: 'Hayden Hall',
      longitude: -71.088767, latitude: 42.339922,
      record_state: { id: id('sel', 1), name: 'draft' },
      verification_status: { id: id('sel', 2), name: 'user_reported' },
    }, true),
  ];

  entrances.records = [
    rawRecord(entrances, 11, {
      entrance_id: 'ENT_SHARED', name: 'Shared doorway',
      longitude: -71.088494, latitude: 42.339839,
      approach_type: { id: id('sel', 3), name: 'ramp' },
      step_free_status: { id: id('sel', 4), name: 'unknown' },
      entry_use: 'UNKNOWN', access_rule: 'unknown',
      availability_note: 'TO BE FILLED — URGENT',
      record_state: 'ready', verification_status: 'user_reported',
    }, true),
    rawRecord(entrances, 12, {
      entrance_id: 'ENT_RICHARDS', name: 'Richards doorway',
      longitude: -71.088631, latitude: 42.339975,
      approach_type: 'steps', record_state: 'draft',
      verification_status: 'user_reported',
    }),
    rawRecord(entrances, 13, {
      entrance_id: 'ENT_HAYDEN', name: 'Hayden doorway',
      longitude: -71.088397, latitude: 42.339597,
      approach_type: 'steps', record_state: 'draft',
      verification_status: 'user_reported',
    }, true),
  ];

  access.records = [
    rawRecord(access, 21, {
      entrance_building_access_id: 'EBA_SHARED_RICHARDS',
      entrance_id: [id('rec', 11)], building_id: [id('rec', 1)],
      access_rule: 'unknown', record_state: 'draft',
      verification_status: 'user_reported',
    }),
    rawRecord(access, 22, {
      entrance_building_access_id: 'EBA_SHARED_HAYDEN',
      entrance_id: [{ id: id('rec', 11), name: 'ENT_SHARED' }],
      building_id: [{ id: id('rec', 2), name: 'BLDG_HAYDEN' }],
      record_state: { name: 'draft' }, verification_status: { name: 'user_reported' },
    }, true),
    rawRecord(access, 23, {
      entrance_building_access_id: 'EBA_RICHARDS',
      entrance_id: [id('rec', 12)], building_id: [id('rec', 1)],
    }),
    rawRecord(access, 24, {
      entrance_building_access_id: 'EBA_HAYDEN',
      entrance_id: [id('rec', 13)], building_id: [id('rec', 2)],
    }),
  ];

  return {
    schemaVersion: 1,
    source: {
      baseId: id('app', 1),
      fetchStartedAt: '2026-10-28T12:00:00.000Z',
      fetchCompletedAt: '2026-10-28T12:00:01.000Z',
      transport: 'test-fixture',
      atomic: false,
    },
    tables: [buildings, entrances, access],
  };
}

const table = (snapshot, name) => snapshot.tables.find(item => item.name === name);
const byId = (records, key, value) => records.find(item => item[key] === value);
const featureIds = collection => collection.features.map(item => item.id).sort();

function expectValidation(snapshot) {
  assert.throws(
    () => normalizeInventory(snapshot),
    error => error instanceof InventoryValidationError
      && Array.isArray(error.issues) && error.issues.length > 0,
  );
}

test('REST and connector field/link shapes resolve to stable inventory relationships', () => {
  const inventory = normalizeInventory(fixture());
  assert.equal(inventory.buildings.length, 2);
  assert.equal(inventory.entrances.length, 3);
  assert.equal(inventory.entrance_building_access.length, 4);
  const sharedHayden = byId(inventory.entrance_building_access,
    'entrance_building_access_id', 'EBA_SHARED_HAYDEN');
  assert.equal(sharedHayden.entrance_id, 'ENT_SHARED');
  assert.equal(sharedHayden.building_id, 'BLDG_HAYDEN');
  assert.equal(byId(inventory.buildings, 'building_id', 'BLDG_HAYDEN').record_state, 'draft');
});

test('shared doors appear once per filtered map and once in the building union', () => {
  const inventory = normalizeInventory(fixture());
  const richards = entranceGeoJSON(inventory, { buildingIds: ['BLDG_RICHARDS'] });
  const hayden = entranceGeoJSON(inventory, { buildingIds: ['BLDG_HAYDEN'] });
  const union = entranceGeoJSON(inventory, {
    buildingIds: ['BLDG_RICHARDS', 'BLDG_HAYDEN', 'BLDG_RICHARDS'],
  });
  assert.deepEqual(featureIds(richards), ['ENT_RICHARDS', 'ENT_SHARED']);
  assert.deepEqual(featureIds(hayden), ['ENT_HAYDEN', 'ENT_SHARED']);
  assert.deepEqual(featureIds(union), ['ENT_HAYDEN', 'ENT_RICHARDS', 'ENT_SHARED']);
  const shared = union.features.find(feature => feature.id === 'ENT_SHARED');
  assert.deepEqual(shared.geometry, { type: 'Point', coordinates: [-71.088494, 42.339839] });
  assert.deepEqual(shared.properties.building_ids, ['BLDG_HAYDEN', 'BLDG_RICHARDS']);
  assert.equal(shared.properties.entrance_id, 'ENT_SHARED');
  assert.equal(union.type, 'FeatureCollection');
  assert.ok(union.bbox[0] < union.bbox[2]);
  assert.ok(union.bbox[1] < union.bbox[3]);
});

test('placeholders and omitted attributes normalize to null without inferred accessibility', () => {
  const inventory = normalizeInventory(fixture());
  const shared = byId(inventory.entrances, 'entrance_id', 'ENT_SHARED');
  assert.equal(shared.approach_type, 'ramp');
  assert.equal(shared.step_free_status, null);
  assert.equal(shared.entry_use, null);
  assert.equal(shared.access_rule, null);
  assert.equal(shared.operational_status, null);
  assert.equal(shared.availability_note, null);
  const feature = entranceGeoJSON(inventory).features.find(item => item.id === 'ENT_SHARED');
  assert.equal(feature.properties.step_free_status, null);
  assert.equal(feature.properties.availability_note, null);
});

for (const [label, longitude, latitude, code] of [
  ['missing pair', null, null, 'missing_coordinates'],
  ['partial pair', null, 42.339839, 'partial_coordinates'],
  ['numeric text', '-71.088494', 42.339839, 'invalid_coordinates'],
  ['NaN', Number.NaN, 42.339839, 'invalid_coordinates'],
  ['infinity', -71.088494, Number.POSITIVE_INFINITY, 'invalid_coordinates'],
  ['longitude out of range', -181, 42.339839, 'coordinates_out_of_bounds'],
  ['latitude out of range', -71.088494, 91, 'coordinates_out_of_bounds'],
]) {
  test(`invalid entrance coordinates: ${label} are reported and never made into a marker`, () => {
    const snapshot = fixture();
    const entrances = table(snapshot, 'Entrances');
    const shared = entrances.records[0];
    cells(shared)[fieldId(entrances, 'longitude')] = longitude;
    cells(shared)[fieldId(entrances, 'latitude')] = latitude;
    const inventory = normalizeInventory(snapshot);
    const normalized = byId(inventory.entrances, 'entrance_id', 'ENT_SHARED');
    assert.equal(normalized.longitude, null);
    assert.equal(normalized.latitude, null);
    assert.equal(inventory.omitted.find(item => item.entrance_id === 'ENT_SHARED')?.code, code);
    const geojson = entranceGeoJSON(inventory);
    assert.ok(!featureIds(geojson).includes('ENT_SHARED'));
    assert.ok(!geojson.features.some(feature =>
      feature.geometry.coordinates[0] === 0 && feature.geometry.coordinates[1] === 0));
  });
}

test('duplicate stable IDs fail instead of merging distinct records', () => {
  const snapshot = fixture();
  const entrances = table(snapshot, 'Entrances');
  cells(entrances.records[1])[fieldId(entrances, 'entrance_id')] = 'ENT_SHARED';
  expectValidation(snapshot);
});

test('zero is a valid numeric coordinate and is not treated as a missing value', () => {
  const snapshot = fixture();
  const entrances = table(snapshot, 'Entrances');
  cells(entrances.records[0])[fieldId(entrances, 'longitude')] = 0;
  cells(entrances.records[0])[fieldId(entrances, 'latitude')] = 0;
  const inventory = normalizeInventory(snapshot);
  const feature = entranceGeoJSON(inventory).features.find(item => item.id === 'ENT_SHARED');
  assert.deepEqual(feature.geometry.coordinates, [0, 0]);
  assert.ok(!inventory.omitted.some(item => item.entrance_id === 'ENT_SHARED'));
});

test('invalid building display coordinates do not prevent valid entrance export', () => {
  const snapshot = fixture();
  const buildings = table(snapshot, 'Buildings');
  cells(buildings.records[0])[fieldId(buildings, 'latitude')] = 95;
  const inventory = normalizeInventory(snapshot);
  const building = byId(inventory.buildings, 'building_id', 'BLDG_RICHARDS');
  assert.equal(building.longitude, null);
  assert.equal(building.latitude, null);
  assert.ok(inventory.warnings.some(item => item.building_id === 'BLDG_RICHARDS'));
  assert.equal(entranceGeoJSON(inventory, { buildingIds: ['BLDG_RICHARDS'] }).features.length, 2);
});

test('duplicate Airtable record IDs fail instead of making link resolution ambiguous', () => {
  const snapshot = fixture();
  const entrances = table(snapshot, 'Entrances');
  entrances.records[1].id = entrances.records[0].id;
  expectValidation(snapshot);
});

test('dangling links fail instead of guessing from linked-record display names', () => {
  const snapshot = fixture();
  const access = table(snapshot, 'EntranceBuildingAccess');
  cells(access.records[0])[fieldId(access, 'building_id')] = [
    { id: id('rec', 999), name: 'BLDG_RICHARDS' },
  ];
  expectValidation(snapshot);
});

for (const links of [[], [id('rec', 1), id('rec', 2)]]) {
  test(`a relationship must have exactly one building target (${links.length} supplied)`, () => {
    const snapshot = fixture();
    const access = table(snapshot, 'EntranceBuildingAccess');
    cells(access.records[0])[fieldId(access, 'building_id')] = links;
    expectValidation(snapshot);
  });
}

test('duplicate doorway/building pairs fail even when junction IDs differ', () => {
  const snapshot = fixture();
  const access = table(snapshot, 'EntranceBuildingAccess');
  access.records.push(rawRecord(access, 25, {
    entrance_building_access_id: 'EBA_DUPLICATE',
    entrance_id: [id('rec', 11)],
    building_id: [id('rec', 1)],
  }));
  expectValidation(snapshot);
});

test('a required schema field missing from the snapshot fails validation', () => {
  const snapshot = fixture();
  const entrances = table(snapshot, 'Entrances');
  entrances.fields = entrances.fields.filter(field => field.name !== 'longitude');
  expectValidation(snapshot);
});

test('name resolution accepts canonical IDs, whitespace, case and apostrophe aliases', () => {
  const inventory = normalizeInventory(fixture());
  for (const query of ['BLDG_RICHARDS', 'richards hall', "Richard's Hall", '  RICHARDS   HALL  ']) {
    assert.equal(resolveBuilding(inventory, query).building_id, 'BLDG_RICHARDS');
  }
  assert.throws(() => resolveBuilding(inventory, 'Nonexistent Hall'));
});

test('ambiguous normalized names request a choice rather than selecting arbitrarily', () => {
  const snapshot = fixture();
  const buildings = table(snapshot, 'Buildings');
  cells(buildings.records[1])[fieldId(buildings, 'name')] = "Richard's Hall";
  const inventory = normalizeInventory(snapshot);
  assert.throws(() => resolveBuilding(inventory, 'Richards Hall'));
  assert.equal(resolveBuilding(inventory, 'BLDG_RICHARDS').building_id, 'BLDG_RICHARDS');
});

test('inventory version depends on content, not fetch time, transport or record ordering', () => {
  const first = fixture();
  const reordered = structuredClone(first);
  reordered.source.fetchStartedAt = '2026-10-29T12:00:00.000Z';
  reordered.source.fetchCompletedAt = '2026-10-29T12:00:02.000Z';
  reordered.source.transport = 'another-transport';
  reordered.tables.reverse();
  for (const item of reordered.tables) {
    item.records.reverse();
    item.fields.reverse();
  }
  const a = normalizeInventory(first);
  const b = normalizeInventory(reordered);
  assert.match(a.inventoryVersion, /^sha256:/);
  assert.equal(a.inventoryVersion, b.inventoryVersion);
  const moved = fixture();
  const entrances = table(moved, 'Entrances');
  cells(entrances.records[0])[fieldId(entrances, 'longitude')] -= 0.000001;
  assert.notEqual(normalizeInventory(moved).inventoryVersion, a.inventoryVersion);
});

test('inventory version is scoped to the source Airtable base', () => {
  const first = fixture();
  const otherBase = structuredClone(first);
  otherBase.source.baseId = id('app', 2);
  assert.notEqual(
    normalizeInventory(first).inventoryVersion,
    normalizeInventory(otherBase).inventoryVersion,
  );
});

for (const [label, value] of [
  ['unparseable text', 'not-a-timestamp'],
  ['date without time', '2026-10-28'],
  ['time without timezone', '2026-10-28T12:00:00.000'],
  ['impossible calendar date', '2026-02-30T12:00:00.000Z'],
  ['non-UTC offset', '2026-10-28T12:00:00.000-04:00'],
]) {
  test(`fetch provenance rejects ${label}`, () => {
    const snapshot = fixture();
    snapshot.source.fetchStartedAt = value;
    assert.throws(
      () => normalizeInventory(snapshot),
      error => error instanceof InventoryValidationError
        && error.issues.some(issue => issue.code === 'invalid_source_timestamp'),
    );
  });
}

test('fetch provenance rejects completion before collection starts', () => {
  const snapshot = fixture();
  snapshot.source.fetchCompletedAt = '2026-10-28T11:59:59.000Z';
  assert.throws(
    () => normalizeInventory(snapshot),
    error => error instanceof InventoryValidationError
      && error.issues.some(issue => issue.code === 'invalid_fetch_interval'),
  );
});

test('UTC timestamps may identify equal instants with different valid representations', () => {
  const snapshot = fixture();
  snapshot.source.fetchStartedAt = '2026-10-28T12:00:00Z';
  snapshot.source.fetchCompletedAt = '2026-10-28T12:00:00.000+00:00';
  const inventory = normalizeInventory(snapshot);
  assert.equal(Date.parse(inventory.source.fetchStartedAt), Date.parse(inventory.source.fetchCompletedAt));
});

for (const [field, value] of [
  ['approach_type', 'teleport'],
  ['record_state', { id: id('sel', 99), name: 'published' }],
]) {
  test(`unsupported non-null ${field} choice is rejected`, () => {
    const snapshot = fixture();
    const entrances = table(snapshot, 'Entrances');
    cells(entrances.records[0])[fieldId(entrances, field)] = value;
    assert.throws(
      () => normalizeInventory(snapshot),
      error => error instanceof InventoryValidationError
        && error.issues.some(issue => issue.code === 'invalid_select_choice' && issue.field === field),
    );
  });
}

test('unassociated entrance remains a point without an invented building owner', () => {
  const snapshot = fixture();
  const entrances = table(snapshot, 'Entrances');
  entrances.records.push(rawRecord(entrances, 14, {
    entrance_id: 'ENT_UNASSOCIATED', name: 'Unassociated doorway',
    longitude: -71.0885, latitude: 42.3395,
  }));
  const inventory = normalizeInventory(snapshot);
  const point = entranceGeoJSON(inventory).features.find(item => item.id === 'ENT_UNASSOCIATED');
  assert.deepEqual(point.properties.building_ids, []);
  assert.ok(!featureIds(entranceGeoJSON(inventory, {
    buildingIds: ['BLDG_RICHARDS'],
  })).includes('ENT_UNASSOCIATED'));
});

test('a building with no entrances produces an empty collection without invalid bounds', () => {
  const snapshot = fixture();
  const buildings = table(snapshot, 'Buildings');
  buildings.records.push(rawRecord(buildings, 3, {
    building_id: 'BLDG_EMPTY', name: 'Empty Hall',
  }));
  const collection = entranceGeoJSON(normalizeInventory(snapshot), { buildingIds: ['BLDG_EMPTY'] });
  assert.deepEqual(collection.features, []);
  assert.ok(!Object.hasOwn(collection, 'bbox'));
});

test('normalization, selection and GeoJSON export do not mutate the source snapshot', () => {
  const snapshot = fixture();
  const original = structuredClone(snapshot);
  const inventory = normalizeInventory(snapshot);
  resolveBuilding(inventory, "Richard's Hall");
  entranceGeoJSON(inventory, { buildingIds: ['BLDG_RICHARDS'] });
  assert.deepEqual(snapshot, original);
});
