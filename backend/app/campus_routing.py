"""Read the active pgRouting pilot graph for the Map tab and the CLI."""

ROUTE_SQL = """
WITH traversal AS (
    SELECT *
    FROM pgr_dijkstra(
        'SELECT id, source, target, cost FROM forge_routing_pilot.edges',
        %s::bigint, %s::bigint, directed => false
    )
), route AS (
    SELECT ST_MakeLine(
        CASE WHEN traversal.node = edges.source THEN edges.geom ELSE ST_Reverse(edges.geom) END
        ORDER BY traversal.path_seq
    ) AS geom
    FROM traversal
    JOIN forge_routing_pilot.edges ON edges.id = traversal.edge
)
SELECT ST_AsGeoJSON(ST_Transform(route.geom, 4326), 9)::json AS geometry,
       (SELECT agg_cost FROM traversal WHERE edge = -1) AS distance_m
FROM route
"""

SNAP_SQL = """
WITH origin AS (
    SELECT ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 26986) AS geom
)
SELECT id, ST_LineLocatePoint(edges.geom, origin.geom) AS fraction,
       ST_Distance(edges.geom, origin.geom) AS offset_m,
       ST_AsGeoJSON(ST_Transform(ST_ClosestPoint(edges.geom, origin.geom), 4326), 9)::json AS point
FROM forge_routing_pilot.edges AS edges CROSS JOIN origin
ORDER BY edges.geom <-> origin.geom, id
LIMIT 1
"""

# A point inside an edge can leave through either endpoint. Include that
# partial edge in the cost and geometry before comparing the two routes.
POINT_ROUTE_SQL = """
WITH snap AS (
    SELECT *, %s::double precision AS fraction
    FROM forge_routing_pilot.edges WHERE id = %s
), ends AS (
    SELECT source AS vertex, ST_Reverse(ST_LineSubstring(geom, 0, fraction)) AS geom
    FROM snap
    UNION ALL
    SELECT target, ST_LineSubstring(geom, fraction, 1) FROM snap
), destinations AS (
    SELECT unnest(%s::bigint[]) AS vertex
), traversal AS (
    SELECT *
    FROM pgr_dijkstra(
        'SELECT id, source, target, cost FROM forge_routing_pilot.edges',
        ARRAY(SELECT vertex FROM ends), ARRAY(SELECT vertex FROM destinations), directed => false
    )
), candidates AS (
    SELECT start_vid, end_vid, agg_cost AS cost FROM traversal WHERE edge = -1
    UNION ALL
    SELECT ends.vertex, destinations.vertex, 0 FROM ends JOIN destinations USING (vertex)
), chosen AS (
    SELECT DISTINCT ON (end_vid) start_vid, end_vid,
           cost + ST_Length(ends.geom) AS distance_m
    FROM candidates JOIN ends ON ends.vertex = start_vid
    ORDER BY end_vid, distance_m, start_vid
), pieces AS (
    SELECT chosen.end_vid, 0 AS seq, ends.geom
    FROM chosen JOIN ends ON ends.vertex = start_vid
    WHERE ST_Length(ends.geom) > 0
    UNION ALL
    SELECT chosen.end_vid, traversal.path_seq,
           CASE WHEN traversal.node = edges.source THEN edges.geom ELSE ST_Reverse(edges.geom) END
    FROM chosen JOIN traversal USING (start_vid, end_vid)
    JOIN forge_routing_pilot.edges AS edges ON edges.id = traversal.edge
), lines AS (
    SELECT end_vid, ST_MakeLine(geom ORDER BY seq) AS geom FROM pieces GROUP BY end_vid
)
SELECT chosen.end_vid, chosen.distance_m,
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


def snap_start(db, longitude, latitude, *, max_offset_m=20):
    snapped = db.execute(SNAP_SQL, (longitude, latitude)).fetchone()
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


def building_doors(db, building_id):
    return db.execute(
        """SELECT vertex_id, entrance_id FROM forge_routing_pilot.entrances
           WHERE %s = ANY(building_ids) AND vertex_id IS NOT NULL
           ORDER BY entrance_id DESC""",
        (building_id,),
    ).fetchall()


def shortest_walk(db, snapped, targets):
    doors = {row["vertex_id"]: row["entrance_id"] for row in targets}
    walks = db.execute(
        POINT_ROUTE_SQL, (snapped["fraction"], snapped["id"], list(doors))
    ).fetchall()
    if not walks:
        raise PilotError(
            "no_route", "No mapped walking route connects from this start point.", 4
        )
    walk = min(walks, key=lambda row: (row["distance_m"], doors[row["end_vid"]]))
    return doors[walk["end_vid"]], walk


def closest_entrance(db, longitude, latitude, building_id):
    db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    snapped = snap_start(db, longitude, latitude)
    entrance_id, walk = shortest_walk(db, snapped, building_doors(db, building_id))
    return {"entrance_id": entrance_id, "distance_m": walk["distance_m"]}


def route_from_point(
    db, longitude, latitude, *, to_id=None, building_id=None, tunnel_id=None
):
    db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    snapped = snap_start(db, longitude, latitude)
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
        targets = building_doors(db, building_id)
    else:
        target = db.execute(
            "SELECT vertex_id, entrance_id FROM forge_routing_pilot.entrances WHERE entrance_id = %s",
            (to_id,),
        ).fetchone()
        if target is None:
            raise PilotError("unknown_entrance", f"Unknown entrance ID: {to_id}", 3)
        if target["vertex_id"] is None:
            raise PilotError(
                "unattached_entrance", "The arrival entrance has no walking path.", 4
            )
        targets = [target]

    entrance_id, walk = shortest_walk(db, snapped, targets)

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


def route(db, from_id, to_id):
    db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    rows = db.execute(
        """SELECT entrance_id, building_ids, vertex_id FROM forge_routing_pilot.entrances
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
    result = db.execute(ROUTE_SQL, (start["vertex_id"], end["vertex_id"])).fetchone()
    if result["geometry"] is None:
        raise PilotError(
            "no_route", f"No walking path connects {from_id} and {to_id}.", 4
        )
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
        "optimization": "shortest_distance",
        "duration_s": None,
        "instructions": None,
        "accessibility": "unverified",
    }
