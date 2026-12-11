"""Read the active pgRouting pilot graph for the Map tab and the CLI."""

import heapq
import math
from collections import defaultdict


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

TUNNEL_OPTIONS_SQL = """
SELECT p.portal_id AS id, p.building_id, p.label AS name,
       p.building_id AS origin_building_id,
       ST_AsGeoJSON(ST_Transform(pt.geom, 4326), 9)::json AS point
FROM forge_routing_pilot.tunnel_portals AS p
JOIN LATERAL (
    SELECT CASE WHEN path.from_portal = p.portal_id THEN ST_StartPoint(path.geom)
                ELSE ST_EndPoint(path.geom) END AS geom
    FROM forge_routing_pilot.tunnel_path AS path
    WHERE path.from_portal = p.portal_id OR path.to_portal = p.portal_id
    ORDER BY path.path_id
    LIMIT 1
) AS pt ON true
WHERE p.building_id IS NOT NULL
ORDER BY p.label, p.portal_id
"""

TUNNEL_NETWORK_SQL = """
SELECT path_id, from_portal, to_portal, ST_Length(geom) AS meters,
       ST_AsGeoJSON(ST_Transform(geom, 4326), 9)::json AS geometry
FROM forge_routing_pilot.tunnel_path
"""

TUNNEL_PORTAL_SQL = """
SELECT p.portal_id, p.building_id, p.label,
       ST_X(ST_Transform(pt.geom, 4326)) AS lon,
       ST_Y(ST_Transform(pt.geom, 4326)) AS lat
FROM forge_routing_pilot.tunnel_portals AS p
JOIN LATERAL (
    SELECT CASE WHEN path.from_portal = p.portal_id THEN ST_StartPoint(path.geom)
                ELSE ST_EndPoint(path.geom) END AS geom
    FROM forge_routing_pilot.tunnel_path AS path
    WHERE path.from_portal = p.portal_id OR path.to_portal = p.portal_id
    ORDER BY path.path_id
    LIMIT 1
) AS pt ON true
"""

DOOR_POINT_SQL = f"""
SELECT entrance.entrance_id, entrance.building_ids, entrance.vertex_id,
       ST_X(ST_Transform(point.geom, 4326)) AS lon,
       ST_Y(ST_Transform(point.geom, 4326)) AS lat
FROM forge_routing_pilot.entrances AS entrance
{ENTRANCE_POINT_JOIN}
WHERE entrance.vertex_id IS NOT NULL
  AND entrance.building_ids && %s::text[]
  AND (NOT %s OR entrance.avoid_ok)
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


# The default pin only. A dragged pin still uses snap_start, which refuses to
# jump across a stair. nearest_m there is the closest edge of any kind, so an
# excluded stair within 1 cm leaves every allowed edge out. This query measures
# distance over allowed edges only.
ALLOWED_START_SQL = """
WITH origin AS (
    SELECT ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 26986) AS geom
)
SELECT ST_AsGeoJSON(ST_Transform(ST_ClosestPoint(e.geom, o.geom), 4326), 9)::json AS point
FROM forge_routing_pilot.edges e
JOIN forge_routing_pilot.walk_edges(%s, 1) allowed ON allowed.id = e.id
CROSS JOIN origin o
ORDER BY ST_Distance(e.geom, o.geom), e.id
LIMIT 1
"""

CAMPUS_START = (-71.0903, 42.3389)


def opening_start(db, avoid_steps=False):
    """Coordinates for the Route tab's starting pin, or None when no path can hold it."""
    longitude, latitude = CAMPUS_START
    try:
        return snap_start(
            db, longitude, latitude, max_offset_m=float("inf"), avoid_steps=avoid_steps
        )["point"]["coordinates"]
    except PilotError as exc:
        if exc.code != "excluded_start":
            return None
    allowed = db.execute(ALLOWED_START_SQL, (longitude, latitude, avoid_steps)).fetchone()
    return allowed["point"]["coordinates"] if allowed else None


# Curry Student Center opens into Ell Hall indoors, so the tunnel drawing has no
# corridor between them. Ell's portal is the arrival for both buildings.
INDOOR_THROUGH = {"BLDG_CURRY": ("BLDG_ELL", "Through Ell Hall")}


def tunnel_options(db):
    table = db.execute(
        "SELECT to_regclass('forge_routing_pilot.tunnel_path') AS name"
    ).fetchone()
    if not table["name"]:
        return []
    rows = [dict(row) for row in db.execute(TUNNEL_OPTIONS_SQL).fetchall()]
    by_building = {row["building_id"]: row for row in rows}
    for guest, (host, label) in INDOOR_THROUGH.items():
        shared = by_building.get(host)
        if not shared:
            continue
        rows.append({
            "id": f"{shared['id']}:{guest}",
            "building_id": guest,
            "name": label,
            "origin_building_id": guest,
            "point": shared["point"],
        })
    return rows


def _meters(start, end):
    lon1, lat1 = start
    lon2, lat2 = end
    lat = math.radians((lat1 + lat2) / 2)
    return math.hypot((lon2 - lon1) * 111_320 * math.cos(lat), (lat2 - lat1) * 110_540)


def _tunnel_between(segments, start, goal):
    """Shortest corridor from one portal to another, or None when they do not connect."""
    if start == goal:
        return 0.0, []
    adjacent = defaultdict(list)
    for segment in segments:
        adjacent[segment["from_portal"]].append(segment)
        adjacent[segment["to_portal"]].append(segment)
    best = {start: 0.0}
    previous = {}
    waiting = [(0.0, start)]
    while waiting:
        distance, portal = heapq.heappop(waiting)
        if distance != best.get(portal):
            continue
        if portal == goal:
            break
        for segment in adjacent[portal]:
            nxt = segment["to_portal"] if segment["from_portal"] == portal else segment["from_portal"]
            candidate = distance + segment["meters"]
            if candidate < best.get(nxt, math.inf):
                best[nxt] = candidate
                previous[nxt] = (portal, segment)
                heapq.heappush(waiting, (candidate, nxt))
    if goal not in best:
        return None
    ordered = []
    portal = goal
    while portal != start:
        portal, segment = previous[portal]
        ordered.append((portal, segment))
    coordinates = []
    for origin, segment in reversed(ordered):
        line = list(segment["geometry"]["coordinates"])
        if segment["from_portal"] != origin:
            line.reverse()
        coordinates.extend(line if not coordinates else line[1:])
    return best[goal], coordinates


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
    tunnel_choice = None
    if tunnel_id:
        portals = {row["portal_id"]: row for row in db.execute(TUNNEL_PORTAL_SQL)}
        requested = tunnel_id
        portal_id, _, guest = tunnel_id.partition(":")
        arrival_name = None
        if guest:
            link = INDOOR_THROUGH.get(guest)
            host = portals.get(portal_id)
            if link and host and host["building_id"] == link[0]:
                tunnel_id = portal_id
                arrival_name = link[1]
        destination = portals.get(tunnel_id)
        if destination is None or not destination["building_id"]:
            raise PilotError(
                "tunnel_unavailable", "This tunnel entrance has no mapped route.", 4
            )
        arrival_name = arrival_name or destination["label"]
        corridors = db.execute(TUNNEL_NETWORK_SQL).fetchall()
        entries = []
        for portal in portals.values():
            if not portal["building_id"]:
                continue
            route = _tunnel_between(corridors, portal["portal_id"], tunnel_id)
            if route is not None:
                entries.append((portal, route))
        building_ids = {portal["building_id"] for portal, _route in entries}
        for guest, (host, _label) in INDOOR_THROUGH.items():
            if host in building_ids:
                building_ids.add(guest)
        doors = db.execute(DOOR_POINT_SQL, (list(building_ids), avoid_steps)).fetchall() if building_ids else []
        if not doors:
            raise PilotError("no_entrance", "No eligible entrance for this building and route setting.", 4)
        walks = db.execute(
            POINT_START + WALK_SQL,
            (snapped["fraction"], avoid_steps, step_weight, snapped["id"],
             [door["vertex_id"] for door in doors], edge_query(avoid_steps, step_weight)),
        ).fetchall()
        walk_by_vertex = {row["end_vid"]: row for row in walks}
        portals_for = defaultdict(list)
        for portal, route in entries:
            portals_for[portal["building_id"]].append((portal, route))
        for guest, (host, _label) in INDOOR_THROUGH.items():
            portals_for[guest].extend(portals_for.get(host, ()))
        for door in doors:
            walk = walk_by_vertex.get(door["vertex_id"])
            if walk is None:
                continue
            door_point = (
                walk["geometry"]["coordinates"][-1]
                if walk["geometry"] else (door["lon"], door["lat"])
            )
            for building in door["building_ids"]:
                for portal, (tunnel_meters, tunnel_coordinates) in portals_for.get(building, ()):
                    portal_point = (portal["lon"], portal["lat"])
                    connector_meters = _meters(door_point, portal_point)
                    total = walk["distance_m"] + connector_meters + tunnel_meters
                    if tunnel_choice is None or total < tunnel_choice["total"]:
                        tunnel_choice = {
                            "total": total,
                            "walk": walk,
                            "entrance_id": door["entrance_id"],
                            "door_point": door_point,
                            "portal": portal,
                            "destination": destination,
                            "connector_meters": connector_meters,
                            "tunnel_meters": tunnel_meters,
                            "tunnel_coordinates": tunnel_coordinates,
                            "arrival_id": requested,
                            "arrival_name": arrival_name,
                        }
        if tunnel_choice is None:
            raise PilotError(
                "no_route", "No mapped walking route connects from this start point.", 4
            )
        entrance_id, walk = tunnel_choice["entrance_id"], tunnel_choice["walk"]
    elif building_id:
        targets = building_doors(db, building_id, avoid_steps)
        entrance_id, walk = shortest_walk(db, snapped, targets, avoid_steps, step_weight)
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
        entrance_id, walk = shortest_walk(db, snapped, [target], avoid_steps, step_weight)

    segments = []
    if walk["geometry"]:
        segments.append({"kind": "surface", "geometry": walk["geometry"]})
    distance = walk["distance_m"]
    if tunnel_choice:
        portal = tunnel_choice["portal"]
        destination = tunnel_choice["destination"]
        portal_point = (portal["lon"], portal["lat"])
        if _meters(tunnel_choice["door_point"], portal_point) > 0.5:
            segments.append({
                "kind": "indoor",
                "geometry": {
                    "type": "LineString",
                    "coordinates": [list(tunnel_choice["door_point"]), list(portal_point)],
                },
            })
        if len(tunnel_choice["tunnel_coordinates"]) >= 2:
            segments.append({
                "kind": "tunnel",
                "geometry": {"type": "LineString", "coordinates": tunnel_choice["tunnel_coordinates"]},
            })
        distance += tunnel_choice["connector_meters"] + tunnel_choice["tunnel_meters"]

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
        "weighted_cost": walk["weighted_cost"] + (
            tunnel_choice["connector_meters"] + tunnel_choice["tunnel_meters"] if tunnel_choice else 0
        ),
        "avoid_steps": avoid_steps,
        "step_weight": step_weight,
        "step_paths": walk["step_paths"],
        "uses_elevator": walk["uses_elevator"],
        "needs_review": walk["needs_review"],
        "accessibility": "unverified",
        "segments": segments,
    }
    if tunnel_choice:
        result["from_entrance"] = {"entrance_id": entrance_id}
        result["from_tunnel_entrance"] = {
            "id": tunnel_choice["portal"]["portal_id"],
            "name": tunnel_choice["portal"]["label"],
        }
        result["to_tunnel_entrance"] = {
            "id": tunnel_choice["arrival_id"],
            "name": tunnel_choice["arrival_name"],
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
