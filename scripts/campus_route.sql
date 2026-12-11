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
ALTER TABLE forge_routing_pilot.entrances
    ADD COLUMN IF NOT EXISTS avoid_ok boolean NOT NULL DEFAULT false;

-- The measured cost remains metres. Apply preferences at query time so that
-- concurrent clients never alter one another's graph.
ALTER TABLE forge_routing_pilot.edges
    ADD COLUMN IF NOT EXISTS segment_index integer,
    ADD COLUMN IF NOT EXISTS has_steps boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS needs_review boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS elevator boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS forward_ok boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS backward_ok boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS edges_source_idx ON forge_routing_pilot.edges(source);
CREATE INDEX IF NOT EXISTS edges_target_idx ON forge_routing_pilot.edges(target);
CREATE INDEX IF NOT EXISTS edges_shape_idx ON forge_routing_pilot.edges USING gist(geom);

CREATE OR REPLACE FUNCTION forge_routing_pilot.walk_edges(
    avoid_steps boolean, step_weight double precision
) RETURNS TABLE (id bigint, source bigint, target bigint, cost double precision,
                 reverse_cost double precision)
LANGUAGE sql STABLE STRICT PARALLEL SAFE AS $$
    SELECT e.id, e.source, e.target,
           CASE WHEN e.forward_ok THEN price.m ELSE -1.0 END,
           CASE WHEN e.backward_ok THEN price.m ELSE -1.0 END
    FROM forge_routing_pilot.edges e
    CROSS JOIN LATERAL (
        SELECT e.cost * CASE WHEN e.has_steps THEN step_weight ELSE 1 END AS m
    ) price
    WHERE (e.forward_ok OR e.backward_ok)
      AND (NOT avoid_steps OR NOT (e.has_steps OR e.needs_review))
      AND step_weight BETWEEN 1 AND 1000
$$;

CREATE TABLE IF NOT EXISTS forge_routing_pilot.build (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    graph_version text NOT NULL,
    inventory_version text NOT NULL
);
ALTER TABLE forge_routing_pilot.build ADD COLUMN IF NOT EXISTS campus_snapshot jsonb;

CREATE TABLE IF NOT EXISTS forge_routing_pilot.tunnel_portals (
    portal_id text PRIMARY KEY,
    building_id text UNIQUE,
    label text NOT NULL
);
ALTER TABLE forge_routing_pilot.tunnel_portals
    DROP COLUMN IF EXISTS exterior_id,
    DROP COLUMN IF EXISTS connector;
ALTER TABLE forge_routing_pilot.tunnel_portals
    ALTER COLUMN building_id DROP NOT NULL;

-- The first pilot stored one Hayden–Snell line. The campus drawing is a network,
-- so a singleton row cannot hold the other corridors.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'forge_routing_pilot'
          AND table_name = 'tunnel_path'
          AND column_name = 'singleton'
    ) THEN
        DROP TABLE forge_routing_pilot.tunnel_path;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS forge_routing_pilot.tunnel_path (
    path_id text PRIMARY KEY,
    from_portal text NOT NULL REFERENCES forge_routing_pilot.tunnel_portals,
    to_portal text NOT NULL REFERENCES forge_routing_pilot.tunnel_portals,
    geom geometry(LineString, 26986) NOT NULL,
    CHECK (from_portal <> to_portal)
);
