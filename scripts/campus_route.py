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


def store_graph(db, graph_version, inventory_version, entrances, edges):
    # Serialize concurrent loads. The previous graph stays visible until commit.
    db.execute("SELECT pg_advisory_xact_lock(19026986)")
    db.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))
    db.execute("DELETE FROM forge_routing_pilot.edges")
    db.execute("DELETE FROM forge_routing_pilot.entrances")
    with db.cursor() as cursor:
        cursor.executemany(
            """INSERT INTO forge_routing_pilot.edges (source, target, path_id, geom)
               VALUES (%s, %s, %s, ST_GeomFromWKB(decode(%s, 'hex'), 26986))""",
            edges,
        )
        cursor.executemany(
            "INSERT INTO forge_routing_pilot.entrances (entrance_id, building_ids, vertex_id) VALUES (%s, %s, %s)",
            entrances,
        )
    db.execute(
        """INSERT INTO forge_routing_pilot.build (graph_version, inventory_version)
           VALUES (%s, %s) ON CONFLICT (singleton) DO UPDATE
           SET graph_version = EXCLUDED.graph_version, inventory_version = EXCLUDED.inventory_version""",
        (graph_version, inventory_version),
    )
    return {
        "graph_version": graph_version,
        "inventory_version": inventory_version,
        "edges": len(edges),
        "attached_entrances": [
            key for key, _, vertex in entrances if vertex is not None
        ],
    }


def load_graph(db, directory, inventory_path):
    from campus_route_graph import build_graph
    from pyproj.exceptions import ProjError
    from shapely.errors import ShapelyError

    try:
        inventory = json.loads(inventory_path.read_text(encoding="utf-8-sig"))
        graph_version, entrances, edges = build_graph(directory, inventory)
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
    return store_graph(db, graph_version, inventory["inventoryVersion"], entrances, edges)


def load_snapshot(db, inventory_path):
    """Load pgRouting from the committed OpenStreetMap GeoJSON, not a QGIS folder."""
    from campus_route_graph import build_graph_from_snapshot
    from pyproj.exceptions import ProjError
    from shapely.errors import ShapelyError

    data = BACKEND / "app/data/campus"
    try:
        inventory = json.loads(inventory_path.read_text(encoding="utf-8-sig"))
        surface = json.loads((data / "surface-ways.geojson").read_text(encoding="utf-8"))
        approaches = json.loads((data / "approaches.geojson").read_text(encoding="utf-8"))
        graph_version, entrances, edges = build_graph_from_snapshot(
            inventory, surface, approaches
        )
    except (
        OSError,
        ValueError,
        KeyError,
        TypeError,
        ShapelyError,
        ProjError,
    ) as exc:
        raise PilotError("invalid_source", str(exc), 2) from exc
    return store_graph(db, graph_version, inventory["inventoryVersion"], entrances, edges)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    load = commands.add_parser(
        "load", help="Rebuild the local pilot graph from the QGIS project folder"
    )
    load.add_argument("qgis_project", type=Path)
    load.add_argument("--inventory", type=Path, default=DEFAULT_INVENTORY)
    snapshot = commands.add_parser(
        "load-snapshot",
        help="Rebuild the pilot graph from the committed OpenStreetMap GeoJSON",
    )
    snapshot.add_argument("--inventory", type=Path, default=DEFAULT_INVENTORY)
    query = commands.add_parser("route", help="Route between two stable entrance IDs")
    query.add_argument("from_entrance_id")
    query.add_argument("to_entrance_id")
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
                    db, args.qgis_project / "data" / "review", args.inventory
                )
            elif args.command == "load-snapshot":
                result = load_snapshot(db, args.inventory)
            else:
                result = route(db, args.from_entrance_id, args.to_entrance_id)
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
