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
    vertex_id bigint
);

CREATE TABLE IF NOT EXISTS forge_routing_pilot.build (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    graph_version text NOT NULL,
    inventory_version text NOT NULL
);
