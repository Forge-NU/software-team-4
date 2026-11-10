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


class PilotError(Exception):
    def __init__(self, code, message, status):
        super().__init__(message)
        self.code = code
        self.status = status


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
