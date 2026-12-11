"""Load and query the local pgRouting pilot. See docs/routing-cli.md."""

import argparse
import json
import os
import sqlite3
import sys
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

BACKEND = Path(__file__).resolve().parents[1] / "backend"
# Keep the standalone script runnable from any working directory.
sys.path.insert(0, str(BACKEND))
from app.campus_routing import PilotError, route

DEFAULT_INVENTORY = BACKEND / "app/data/campus/inventory.json"


def load_graph(db, directory, inventory_path, *, expanded=False):
    from campus_route_graph import build_graph
    from pyproj.exceptions import ProjError
    from shapely.errors import ShapelyError

    try:
        if expanded:
            from campus_step_graph import build_campus

            inventory, graph = build_campus(directory)
            graph_version, entrances, edges, portals, tunnel = graph
        else:
            inventory = json.loads(inventory_path.read_text(encoding="utf-8-sig"))
            graph_version, entrances, edges, portals, tunnel = build_graph(
                directory, inventory
            )
            edges = [(*edge, None, False, False, False, True, True) for edge in edges]
            entrances = [(*door, False) for door in entrances]
    except (
        OSError,
        ValueError,
        KeyError,
        TypeError,
        sqlite3.Error,
        ShapelyError,
        ProjError,
    ) as exc:
        raise PilotError("invalid_source", str(exc), 2) from exc

    # Serialize concurrent loads. The previous graph stays visible until commit.
    db.execute("SELECT pg_advisory_xact_lock(19026986)")
    db.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))
    db.execute("DELETE FROM forge_routing_pilot.tunnel_path")
    db.execute("DELETE FROM forge_routing_pilot.tunnel_portals")
    db.execute("DELETE FROM forge_routing_pilot.edges")
    db.execute("DELETE FROM forge_routing_pilot.entrances")
    with db.cursor() as cursor:
        cursor.executemany(
            """INSERT INTO forge_routing_pilot.edges
               (source, target, path_id, geom, segment_index, has_steps, needs_review,
                elevator, forward_ok, backward_ok)
               VALUES (%s, %s, %s, ST_GeomFromWKB(decode(%s, 'hex'), 26986),
                       %s, %s, %s, %s, %s, %s)""",
            edges,
        )
        cursor.executemany(
            """INSERT INTO forge_routing_pilot.entrances
               (entrance_id, building_ids, vertex_id, approach_type, avoid_ok)
               VALUES (%s, %s, %s, %s, %s)""",
            entrances,
        )
        cursor.executemany(
            """INSERT INTO forge_routing_pilot.tunnel_portals
               (portal_id, building_id, label) VALUES (%s, %s, %s)""",
            portals,
        )
        cursor.executemany(
            """INSERT INTO forge_routing_pilot.tunnel_path
               (path_id, from_portal, to_portal, geom)
               VALUES (%s, %s, %s, ST_GeomFromWKB(decode(%s, 'hex'), 26986))""",
            tunnel,
        )
    db.execute(
        """INSERT INTO forge_routing_pilot.build (graph_version, inventory_version, campus_snapshot)
           VALUES (%s, %s, %s::jsonb) ON CONFLICT (singleton) DO UPDATE
           SET graph_version = EXCLUDED.graph_version, inventory_version = EXCLUDED.inventory_version,
               campus_snapshot = EXCLUDED.campus_snapshot""",
        (graph_version, inventory["inventoryVersion"], json.dumps(inventory) if expanded else None),
    )
    return {
        "graph_version": graph_version,
        "inventory_version": inventory["inventoryVersion"],
        "edges": len(edges),
        "tunnel_portals": [portal[0] for portal in portals],
        "attached_entrances": [
            key for key, _, vertex, *_ in entrances if vertex is not None
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    load = commands.add_parser(
        "load", help="Rebuild the local pilot graph from the QGIS project folder"
    )
    load.add_argument("qgis_project", type=Path)
    load.add_argument("--inventory", type=Path, default=DEFAULT_INVENTORY)
    load.add_argument("--expanded", action="store_true", help="Use extension/ready plus reviewed stair ranges")
    query = commands.add_parser("route", help="Route between two stable entrance IDs")
    query.add_argument("from_entrance_id")
    query.add_argument("to_entrance_id")
    query.add_argument("--avoid-steps", action="store_true")
    query.add_argument("--step-weight", type=float, default=1, help="Stair distance multiplier, 1–1000")
    query.add_argument(
        "--accessible", action="store_true", help="Require a verified accessible route"
    )

    args = parser.parse_args()
    try:
        if args.command == "route" and args.accessible:
            raise PilotError(
                "accessibility_unverified",
                "The pilot has no verified accessible profile.",
                2,
            )
        dsn = os.environ.get("FORGE_ROUTING_DSN")
        if not dsn:
            raise PilotError(
                "missing_dsn", "Set FORGE_ROUTING_DSN to your local pilot database.", 2
            )
        with psycopg.connect(dsn, connect_timeout=5, row_factory=dict_row) as db:
            if args.command == "load":
                result = load_graph(
                    db,
                    args.qgis_project / ("extension" if args.expanded else "data/review"),
                    args.inventory,
                    expanded=args.expanded,
                )
            else:
                result = route(db, args.from_entrance_id, args.to_entrance_id,
                               avoid_steps=args.avoid_steps, step_weight=args.step_weight)
    except PilotError as exc:
        print(json.dumps({"error": exc.code, "message": str(exc)}), file=sys.stderr)
        return exc.status
    except psycopg.Error as exc:
        message = (
            exc.diag.message_primary
            or "Could not connect to the pilot database. Check FORGE_ROUTING_DSN."
        )
        print(
            json.dumps({"error": "database_error", "message": message}), file=sys.stderr
        )
        return 5

    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
