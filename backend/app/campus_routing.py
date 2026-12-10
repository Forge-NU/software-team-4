"""Read the active pgRouting pilot graph for the Map tab and the CLI."""

import math


# pgRouting runs the edge subquery in its own SQL context. Its only variable
# tokens are a boolean literal and a validated, finite, canonical Python float.
def edge_query(avoid_steps, step_weight):
    weight = float(step_weight)
    if not math.isfinite(weight) or not 1 <= weight <= 1000:
        raise PilotError("invalid_weight", "Step weight must be between 1 and 1000.", 2)
    avoid = "true" if avoid_steps else "false"
    return f"SELECT * FROM forge_routing_pilot.walk_edges({avoid}, {weight!r})"


def require_profile(db, avoid_steps, step_weight):
    if avoid_steps or step_weight != 1:
        edge_query(avoid_steps, step_weight)
        row = db.execute(
            "SELECT campus_snapshot IS NOT NULL AS ready FROM forge_routing_pilot.build"
        ).fetchone()
        if not row or not row["ready"]:
            raise PilotError(
                "profile_unavailable", "Load the expanded stair inventory to use this option.", 4
            )


# Use the same directed graph for pin placement and routing. Prefer an eligible
# edge at a junction. Do not snap a pin across a flight onto the opposite side.
SNAP_SQL = """
WITH origin AS (
    SELECT ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 26986) AS geom
), nearby AS (
    SELECT e.*, ST_Distance(e.geom, o.geom) AS offset_m, o.geom AS pin,
           min(ST_Distance(e.geom, o.geom)) OVER () AS nearest_m
    FROM forge_routing_pilot.edges e CROSS JOIN origin o
    WHERE (e.forward_ok OR e.backward_ok)
)
SELECT n.id, ST_LineLocatePoint(n.geom, n.pin) AS fraction, n.offset_m,
       ST_AsGeoJSON(ST_Transform(ST_ClosestPoint(n.geom, n.pin), 4326), 9)::json AS point
FROM nearby n JOIN forge_routing_pilot.walk_edges(%s, 1) allowed ON allowed.id = n.id
WHERE n.offset_m <= n.nearest_m + 0.01
ORDER BY n.offset_m, n.id LIMIT 1
"""

# A pin in an edge can leave only via an allowed direction. Price the exact
# substring proportionally, and count a zero-length departure at a junction
# even on a one-way edge. The second entry point handles fixed door pairs.
POINT_START = """
WITH snap AS (
    SELECT e.*, %s::float8 AS fraction, w.cost AS fwd, w.reverse_cost AS rev
    FROM forge_routing_pilot.edges e
    JOIN forge_routing_pilot.walk_edges(%s, %s) w USING (id)
    WHERE e.id = %s
), ends AS (
    SELECT source AS vertex, id, ST_Reverse(ST_LineSubstring(geom, 0, fraction)) AS geom,
           fraction * rev AS price FROM snap WHERE rev >= 0 OR fraction = 0
    UNION ALL
    SELECT target, id, ST_LineSubstring(geom, fraction, 1), (1 - fraction) * fwd
    FROM snap WHERE fwd >= 0 OR fraction = 1
)
"""
VERTEX_START = """
WITH ends AS (
    SELECT %s::bigint AS vertex, NULL::bigint AS id,
           NULL::geometry AS geom, 0::float8 AS price
)
"""

WALK_SQL = """
, destinations AS (
    SELECT unnest(%s::bigint[]) AS vertex
), traversal AS (
    SELECT * FROM pgr_dijkstra(
        %s::text, ARRAY(SELECT vertex FROM ends), ARRAY(SELECT vertex FROM destinations),
        directed => true
    )
), candidates AS (
    SELECT start_vid, end_vid, agg_cost AS price FROM traversal WHERE edge = -1
    UNION ALL
    SELECT ends.vertex, destinations.vertex, 0 FROM ends JOIN destinations USING (vertex)
), chosen AS (
    SELECT DISTINCT ON (end_vid) start_vid, end_vid,
           c.price + ends.price AS weighted_cost
    FROM candidates c JOIN ends ON ends.vertex = start_vid
    ORDER BY end_vid, weighted_cost, start_vid
), pieces AS (
    SELECT chosen.end_vid, 0 AS seq, ends.id, ends.geom
    FROM chosen JOIN ends ON ends.vertex = start_vid
    WHERE ST_Length(ends.geom) > 0
    UNION ALL
    SELECT chosen.end_vid, t.path_seq, e.id,
           CASE WHEN t.node = e.source THEN e.geom ELSE ST_Reverse(e.geom) END
    FROM chosen JOIN traversal t USING (start_vid, end_vid)
    JOIN forge_routing_pilot.edges e ON e.id = t.edge
), lines AS (
    SELECT p.end_vid, ST_MakeLine(p.geom ORDER BY p.seq) AS geom,
           sum(ST_Length(p.geom)) AS distance_m,
           array_agg(DISTINCT e.path_id ORDER BY e.path_id) FILTER (WHERE e.has_steps) AS step_paths,
           bool_or(e.elevator) AS uses_elevator,
           bool_or(e.needs_review) AS needs_review
    FROM pieces p JOIN forge_routing_pilot.edges e ON e.id = p.id GROUP BY p.end_vid
)
SELECT chosen.end_vid, chosen.weighted_cost, coalesce(distance_m, 0) AS distance_m,
       coalesce(step_paths, ARRAY[]::text[]) AS step_paths,
       coalesce(uses_elevator, false) AS uses_elevator, coalesce(needs_review, false) AS needs_review,
       ST_AsGeoJSON(ST_Transform(lines.geom, 4326), 9)::json AS geometry
FROM chosen LEFT JOIN lines USING (end_vid)
"""

ENTRANCE_POINT_JOIN = """
JOIN LATERAL (
    SELECT CASE WHEN source = entrance.vertex_id THEN ST_StartPoint(geom)
                ELSE ST_EndPoint(geom) END AS geom
    FROM forge_routing_pilot.edges
    WHERE source = entrance.vertex_id OR target = entrance.vertex_id
    ORDER BY id LIMIT 1
) AS point ON true
"""

TUNNEL_PATH_SQL = """
SELECT origin.portal_id, origin.building_id, origin.label,
       destination.portal_id AS destination_id, destination.label AS destination_label,
       destination.building_id AS destination_building_id, direction.geom
FROM forge_routing_pilot.tunnel_path AS path
 CROSS JOIN LATERAL (VALUES
    (path.from_portal, path.to_portal, path.geom),
    (path.to_portal, path.from_portal, ST_Reverse(path.geom))
) AS direction (origin_id, destination_id, geom)
JOIN forge_routing_pilot.tunnel_portals AS origin
     ON origin.portal_id = direction.origin_id
JOIN forge_routing_pilot.tunnel_portals AS destination
     ON destination.portal_id = direction.destination_id
"""

TUNNEL_SQL = f"""
WITH legs AS (
    SELECT path.*,
           ST_MakeLine(point.geom, ST_StartPoint(path.geom)) AS connector
    FROM ({TUNNEL_PATH_SQL}) AS path
    CROSS JOIN forge_routing_pilot.entrances AS entrance
    {ENTRANCE_POINT_JOIN}
    WHERE path.destination_id = %s AND entrance.entrance_id = %s
)
SELECT portal_id, label, destination_id, destination_label,
       ST_Length(geom) + ST_Length(connector) AS distance_m,
       ST_AsGeoJSON(ST_Transform(geom, 4326), 9)::json AS tunnel,
       ST_AsGeoJSON(ST_Transform(connector, 4326), 9)::json AS connector
FROM legs
"""

TUNNEL_OPTIONS_SQL = f"""
SELECT destination_id AS id, destination_building_id AS building_id,
       destination_label AS name, building_id AS origin_building_id,
       ST_AsGeoJSON(ST_Transform(ST_EndPoint(geom), 4326), 9)::json AS point,
       ST_AsGeoJSON(ST_Transform(geom, 4326), 9)::json AS sketch
FROM ({TUNNEL_PATH_SQL}) AS path
WHERE EXISTS (
    SELECT 1
    FROM forge_routing_pilot.entrances AS entrance
    WHERE path.building_id = ANY(entrance.building_ids) AND entrance.vertex_id IS NOT NULL
)
ORDER BY destination_label, destination_id
"""


class PilotError(Exception):
    def __init__(self, code, message, status):
        super().__init__(message)
        self.code = code
        self.status = status


def snap_start(db, longitude, latitude, *, max_offset_m=20, avoid_steps=False):
    require_profile(db, avoid_steps, 1)
    snapped = db.execute(SNAP_SQL, (longitude, latitude, avoid_steps)).fetchone()
    if snapped is None and avoid_steps:
        raise PilotError("excluded_start", "Move the pin onto a path away from stairs or uncertain steps.", 4)
    if snapped is None or snapped["offset_m"] > max_offset_m:
        raise PilotError(
            "no_walking_path", "Drop the start pin near a mapped walking path.", 4
        )
    return snapped


def tunnel_options(db):
    table = db.execute(
        "SELECT to_regclass('forge_routing_pilot.tunnel_path') AS name"
    ).fetchone()
    return db.execute(TUNNEL_OPTIONS_SQL).fetchall() if table["name"] else []


def building_doors(db, building_id, avoid_steps=False):
    return db.execute(
        """SELECT vertex_id, entrance_id FROM forge_routing_pilot.entrances
           WHERE %s = ANY(building_ids) AND vertex_id IS NOT NULL
           AND (NOT %s OR avoid_ok) ORDER BY entrance_id DESC""",
        (building_id, avoid_steps),
    ).fetchall()


def shortest_walk(db, snapped, targets, avoid_steps=False, step_weight=1):
    doors = {row["vertex_id"]: row["entrance_id"] for row in targets}
    if not doors:
        raise PilotError("no_entrance", "No eligible entrance for this building and route setting.", 4)
    walks = db.execute(
        POINT_START + WALK_SQL,
        (snapped["fraction"], avoid_steps, step_weight, snapped["id"], list(doors),
         edge_query(avoid_steps, step_weight)),
    ).fetchall()
    if not walks:
        raise PilotError(
            "no_route", "No mapped walking route connects from this start point.", 4
        )
    walk = min(walks, key=lambda row: (row["weighted_cost"], row["distance_m"], doors[row["end_vid"]]))
    return doors[walk["end_vid"]], walk


def closest_entrance(db, longitude, latitude, building_id, *, avoid_steps=False, step_weight=1):
    db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    require_profile(db, avoid_steps, step_weight)
    snapped = snap_start(db, longitude, latitude, avoid_steps=avoid_steps)
    entrance_id, walk = shortest_walk(db, snapped, building_doors(db, building_id, avoid_steps),
                                      avoid_steps, step_weight)
    return {"entrance_id": entrance_id, "distance_m": walk["distance_m"],
            "weighted_cost": walk["weighted_cost"], "step_paths": walk["step_paths"],
            "uses_elevator": walk["uses_elevator"]}


def route_from_point(
    db, longitude, latitude, *, to_id=None, building_id=None, tunnel_id=None, avoid_steps=False, step_weight=1
):
    db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    require_profile(db, avoid_steps, step_weight)
    if tunnel_id and (avoid_steps or step_weight != 1):
        raise PilotError("unsupported_tunnel", "Tunnel transitions have no reviewed stair profile.", 4)
    snapped = snap_start(db, longitude, latitude, avoid_steps=avoid_steps)
    if tunnel_id:
        portal = next(
            (portal for portal in tunnel_options(db) if portal["id"] == tunnel_id), None
        )
        if portal is None:
            raise PilotError(
                "tunnel_unavailable", "This tunnel entrance has no mapped route.", 4
            )
        building_id = portal["origin_building_id"]

    if building_id:
        targets = building_doors(db, building_id, avoid_steps)
    else:
        target = db.execute(
            "SELECT vertex_id, entrance_id, avoid_ok FROM forge_routing_pilot.entrances WHERE entrance_id = %s",
            (to_id,),
        ).fetchone()
        if target is None:
            raise PilotError("unknown_entrance", f"Unknown entrance ID: {to_id}", 3)
        if target["vertex_id"] is None:
            raise PilotError(
                "unattached_entrance", "The arrival entrance has no walking path.", 4
            )
        if avoid_steps and not target["avoid_ok"]:
            raise PilotError("excluded_door", "This entrance has stairs or an unresolved approach.", 4)
        targets = [target]

    entrance_id, walk = shortest_walk(db, snapped, targets, avoid_steps, step_weight)

    segments = []
    if walk["geometry"]:
        segments.append({"kind": "surface", "geometry": walk["geometry"]})
    distance = walk["distance_m"]
    if tunnel_id:
        portal = db.execute(TUNNEL_SQL, (tunnel_id, entrance_id)).fetchone()
        segments.extend(
            [
                {"kind": "indoor", "geometry": portal["connector"]},
                {"kind": "tunnel", "geometry": portal["tunnel"]},
            ]
        )
        distance += portal["distance_m"]

    coordinates = (
        list(segments[0]["geometry"]["coordinates"])
        if segments
        else [snapped["point"]["coordinates"]] * 2
    )
    for segment in segments[1:]:
        coordinates.extend(segment["geometry"]["coordinates"][1:])
    result = {
        "geometry": {"type": "LineString", "coordinates": coordinates},
        "distance_m": distance,
        "weighted_cost": walk["weighted_cost"] + (portal["distance_m"] if tunnel_id else 0),
        "avoid_steps": avoid_steps,
        "step_weight": step_weight,
        "step_paths": walk["step_paths"],
        "uses_elevator": walk["uses_elevator"],
        "needs_review": walk["needs_review"],
        "accessibility": "unverified",
        "segments": segments,
    }
    if tunnel_id:
        result["from_entrance"] = {"entrance_id": entrance_id}
        result["from_tunnel_entrance"] = {
            "id": portal["portal_id"],
            "name": portal["label"],
        }
        result["to_tunnel_entrance"] = {
            "id": portal["destination_id"],
            "name": portal["destination_label"],
        }
    else:
        result["to_entrance"] = {"entrance_id": entrance_id}
    return result


def route(db, from_id, to_id, *, avoid_steps=False, step_weight=1):
    db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    require_profile(db, avoid_steps, step_weight)
    rows = db.execute(
        """SELECT entrance_id, building_ids, vertex_id, avoid_ok FROM forge_routing_pilot.entrances
           WHERE entrance_id = ANY(%s)""",
        ([from_id, to_id],),
    )
    entrances = {row["entrance_id"]: row for row in rows}
    for key in (from_id, to_id):
        if key not in entrances:
            raise PilotError("unknown_entrance", f"Unknown entrance ID: {key}", 3)
    if from_id == to_id:
        raise PilotError("same_entrance", "Choose two distinct doorway IDs.", 2)
    for key in (from_id, to_id):
        if entrances[key]["vertex_id"] is None:
            raise PilotError(
                "unattached_entrance", f"No pilot graph attachment for {key}.", 4
            )

    start, end = entrances[from_id], entrances[to_id]
    if avoid_steps and not (start["avoid_ok"] and end["avoid_ok"]):
        raise PilotError("excluded_door", "An endpoint has stairs or an unresolved approach.", 4)
    result = db.execute(
        VERTEX_START + WALK_SQL,
        (start["vertex_id"], [end["vertex_id"]], edge_query(avoid_steps, step_weight)),
    ).fetchone()
    if not result or result["geometry"] is None:
        raise PilotError(
            "no_route", f"No walking path connects {from_id} and {to_id}.", 4
        )
    result.pop("end_vid")
    versions = db.execute(
        "SELECT graph_version, inventory_version FROM forge_routing_pilot.build"
    ).fetchone()
    return {
        **versions,
        **result,
        "from_entrance": {
            "entrance_id": from_id,
            "building_ids": start["building_ids"],
        },
        "to_entrance": {"entrance_id": to_id, "building_ids": end["building_ids"]},
        "optimization": "avoid_steps" if avoid_steps else ("weighted" if step_weight != 1 else "shortest_distance"),
        "avoid_steps": avoid_steps,
        "step_weight": step_weight,
        "duration_s": None,
        "instructions": None,
        "accessibility": "unverified",
    }
