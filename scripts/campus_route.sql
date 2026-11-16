CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgrouting;
CREATE SCHEMA IF NOT EXISTS forge_routing_pilot;

CREATE TABLE IF NOT EXISTS forge_routing_pilot.edges (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source bigint NOT NULL,
    target bigint NOT NULL CHECK (target <> source),
    path_id text NOT NULL,
    geom geometry(LineString, 26986) NOT NULL,
    cost double precision GENERATED ALWAYS AS (ST_Length(geom)) STORED CHECK (cost > 0)
);

CREATE TABLE IF NOT EXISTS forge_routing_pilot.entrances (
    entrance_id text PRIMARY KEY,
    building_ids text[] NOT NULL,
    vertex_id bigint,
    approach_type text
);
ALTER TABLE forge_routing_pilot.entrances ADD COLUMN IF NOT EXISTS approach_type text;

CREATE TABLE IF NOT EXISTS forge_routing_pilot.build (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    graph_version text NOT NULL,
    inventory_version text NOT NULL
);

CREATE TABLE IF NOT EXISTS forge_routing_pilot.tunnel_portals (
    portal_id text PRIMARY KEY,
    building_id text NOT NULL UNIQUE,
    label text NOT NULL
);
ALTER TABLE forge_routing_pilot.tunnel_portals
    DROP COLUMN IF EXISTS exterior_id,
    DROP COLUMN IF EXISTS connector;

CREATE TABLE IF NOT EXISTS forge_routing_pilot.tunnel_path (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    from_portal text NOT NULL REFERENCES forge_routing_pilot.tunnel_portals,
    to_portal text NOT NULL REFERENCES forge_routing_pilot.tunnel_portals,
    geom geometry(LineString, 26986) NOT NULL,
    CHECK (from_portal <> to_portal)
);
