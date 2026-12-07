"""Load a walkable campus graph into the local routing database.

The reviewed QGIS files are optional. Walkable ways come from OpenStreetMap
(© OpenStreetMap contributors, ODbL). Doors and place names come from the
campus database, plus named campus buildings OpenStreetMap already maps.
"""

import json
import os
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import urlparse

import psycopg
from pyproj import Transformer
from shapely.geometry import LineString, Point
from shapely.ops import substring

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = Path(__file__).with_name("campus_route.sql")
BBOX = (42.332, -71.102, 42.346, -71.080)  # south, west, north, east
WALKABLE = {
    "footway", "path", "pedestrian", "steps", "corridor", "cycleway",
    "living_street", "service", "residential", "unclassified", "tertiary", "secondary",
}
CAMPUS_WORDS = (
    "hall", "library", "center", "centre", "complex", "building", "pavilion",
    "commons", "quad", "house", "lab", "school", "college", "institute",
    "arena", "gym", "auditorium", "museum", "union",
)
PROJECT = Transformer.from_crs(4326, 26986, always_xy=True)


def env_value(name: str) -> str:
    for line in (ROOT / "backend" / ".env").read_text().splitlines():
        if line.startswith(name + "="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    value = os.environ.get(name)
    if not value:
        raise SystemExit(f"Set {name} in backend/.env")
    return value


def campus_map() -> ET.Element:
    path = Path("/tmp/campus-map.osm")
    if not path.exists() or path.stat().st_size < 100_000:
        south, west, north, east = BBOX
        urllib.request.urlretrieve(
            f"https://api.openstreetmap.org/api/0.6/map?bbox={west},{south},{east},{north}",
            path,
        )
    return ET.parse(path).getroot()


class Graph:
    def __init__(self):
        self.nodes: dict[tuple[float, float], int] = {}
        self.coords: dict[int, tuple[float, float]] = {}
        self.edges: list[dict] = []

    def node(self, x: float, y: float) -> int:
        key = (round(x, 2), round(y, 2))
        found = self.nodes.get(key)
        if found is not None:
            return found
        identifier = len(self.nodes) + 1
        self.nodes[key] = identifier
        self.coords[identifier] = key
        return identifier

    def add_line(self, coordinates: list[tuple[float, float]]):
        points = []
        for longitude, latitude in coordinates:
            points.append(PROJECT.transform(longitude, latitude))
        ids = [self.node(x, y) for x, y in points]
        for start, end in zip(ids, ids[1:]):
            if start == end:
                continue
            line = LineString([self.coords[start], self.coords[end]])
            if line.length < 0.2:
                continue
            self.edges.append({"source": start, "target": end, "line": line})

    def connect(self, longitude: float, latitude: float) -> int | None:
        x, y = PROJECT.transform(longitude, latitude)
        target = Point(x, y)
        best = None
        for index, edge in enumerate(self.edges):
            distance = edge["line"].distance(target)
            if best is None or distance < best[0]:
                best = (distance, index)
        if best is None or best[0] > 120:
            return None
        edge = self.edges[best[1]]
        distance_along = edge["line"].project(target)
        if distance_along <= 0.3:
            joint = edge["source"]
        elif distance_along >= edge["line"].length - 0.3:
            joint = edge["target"]
        else:
            head = substring(edge["line"], 0, distance_along, normalized=False)
            tail = substring(edge["line"], distance_along, edge["line"].length, normalized=False)
            joint = self.node(*head.coords[-1])
            self.edges.pop(best[1])
            self.edges.append({"source": edge["source"], "target": joint, "line": head})
            self.edges.append({"source": joint, "target": edge["target"], "line": tail})
        door = self.node(x, y)
        if door != joint:
            spur = LineString([self.coords[joint], self.coords[door]])
            if spur.length >= 0.2:
                self.edges.append({"source": joint, "target": door, "line": spur})
        return door


def campus_points(campus_dsn: str):
    buildings = []
    dining = []
    with psycopg.connect(campus_dsn) as db:
        for row in db.execute(
            """SELECT b.building_id, b.name,
                      ST_X(b.location) AS longitude, ST_Y(b.location) AS latitude
               FROM buildings b WHERE b.location IS NOT NULL ORDER BY b.building_id"""
        ):
            doors = db.execute(
                """SELECT ST_X(e.location), ST_Y(e.location)
                   FROM building_entrances e
                   JOIN entrance_buildings link ON link.entrance_id = e.entrance_id
                   WHERE link.building_id = %s AND e.location IS NOT NULL""",
                (row[0],),
            ).fetchall()
            buildings.append({
                "id": f"db-building-{row[0]}",
                "name": row[1],
                "longitude": row[2],
                "latitude": row[3],
                "doors": doors or [(row[2], row[3])],
            })
        for row in db.execute(
            """SELECT d.dining_id, d.name, d.building_id,
                      ST_X(d.location), ST_Y(d.location)
               FROM dining_locations d WHERE d.location IS NOT NULL ORDER BY d.dining_id"""
        ):
            dining.append({
                "id": f"db-dining-{row[0]}",
                "name": row[1],
                "building_id": None if row[2] is None else f"db-building-{row[2]}",
                "longitude": row[3],
                "latitude": row[4],
            })
    return buildings, dining


def osm_places(root: ET.Element, known_names: set[str]):
    nodes = {
        node.get("id"): (float(node.get("lon")), float(node.get("lat")))
        for node in root.findall("node")
    }
    lines = []
    buildings = []
    for way in root.findall("way"):
        tags = {tag.get("k"): tag.get("v") for tag in way.findall("tag")}
        coordinates = [nodes[ref.get("ref")] for ref in way.findall("nd") if ref.get("ref") in nodes]
        if tags.get("highway") in WALKABLE and len(coordinates) >= 2:
            lines.append(coordinates)
        name = (tags.get("name") or "").strip()
        if not tags.get("building") or len(name) < 3 or name.casefold() in known_names:
            continue
        if not any(word in name.casefold() for word in CAMPUS_WORDS) or not coordinates:
            continue
        longitude = sum(point[0] for point in coordinates) / len(coordinates)
        latitude = sum(point[1] for point in coordinates) / len(coordinates)
        buildings.append({
            "id": f"osm-way-{way.get('id')}",
            "name": name,
            "longitude": longitude,
            "latitude": latitude,
            "doors": [(longitude, latitude)],
        })
    return lines, buildings


def main():
    campus_dsn = env_value("DATABASE_URL").replace("postgresql+psycopg://", "postgresql://", 1)
    routing_dsn = env_value("FORGE_ROUTING_DSN")
    buildings, dining = campus_points(campus_dsn)
    lines, named = osm_places(campus_map(), {place["name"].casefold() for place in buildings})
    graph = Graph()
    for line in lines:
        graph.add_line(line)
    buildings.extend(named)

    entrances = []
    for building in buildings:
        attached = []
        for longitude, latitude in building["doors"]:
            vertex = graph.connect(longitude, latitude)
            if vertex is not None:
                attached.append(vertex)
        building["vertices"] = attached
        for index, vertex in enumerate(attached, start=1):
            entrances.append((f"{building['id']}-{index}", [building["id"]], vertex, "unknown"))

    for place in dining:
        if place["building_id"] is None:
            vertex = graph.connect(place["longitude"], place["latitude"])
            if vertex is None:
                continue
            place["building_id"] = place["id"]
            entrances.append((f"{place['id']}-1", [place["id"]], vertex, "unknown"))
            buildings.append({
                "id": place["id"],
                "name": place["name"],
                "longitude": place["longitude"],
                "latitude": place["latitude"],
                "vertices": [vertex],
            })

    attached_ids = {building["id"] for building in buildings if building.get("vertices")}
    with psycopg.connect(routing_dsn) as db:
        db.execute(SCHEMA.read_text())
        db.execute(
            """CREATE TABLE IF NOT EXISTS forge_routing_pilot.destinations (
                   id text PRIMARY KEY,
                   building_id text NOT NULL,
                   name text NOT NULL,
                   kind text NOT NULL,
                   longitude double precision NOT NULL,
                   latitude double precision NOT NULL
               )"""
        )
        db.execute("DELETE FROM forge_routing_pilot.destinations")
        db.execute("DELETE FROM forge_routing_pilot.tunnel_path")
        db.execute("DELETE FROM forge_routing_pilot.tunnel_portals")
        db.execute("DELETE FROM forge_routing_pilot.edges")
        db.execute("DELETE FROM forge_routing_pilot.entrances")
        with db.cursor() as cursor:
            cursor.executemany(
                """INSERT INTO forge_routing_pilot.edges (source, target, path_id, geom)
                   VALUES (%s, %s, %s, ST_GeomFromWKB(decode(%s, 'hex'), 26986))""",
                [
                    (edge["source"], edge["target"], f"osm-{index}", edge["line"].wkb.hex())
                    for index, edge in enumerate(graph.edges, start=1)
                ],
            )
            cursor.executemany(
                """INSERT INTO forge_routing_pilot.entrances
                   (entrance_id, building_ids, vertex_id, approach_type)
                   VALUES (%s, %s, %s, %s)""",
                entrances,
            )
            cursor.executemany(
                """INSERT INTO forge_routing_pilot.destinations
                   (id, building_id, name, kind, longitude, latitude)
                   VALUES (%s, %s, %s, 'building', %s, %s)""",
                [
                    (building["id"], building["id"], building["name"], building["longitude"], building["latitude"])
                    for building in buildings if building["id"] in attached_ids
                ],
            )
            cursor.executemany(
                """INSERT INTO forge_routing_pilot.destinations
                   (id, building_id, name, kind, longitude, latitude)
                   VALUES (%s, %s, %s, 'place', %s, %s)""",
                [
                    (place["id"], place["building_id"], place["name"], place["longitude"], place["latitude"])
                    for place in dining
                    if place["building_id"] in attached_ids and place["building_id"] != place["id"]
                ],
            )
        db.execute(
            """INSERT INTO forge_routing_pilot.build (graph_version, inventory_version)
               VALUES (%s, %s) ON CONFLICT (singleton) DO UPDATE
               SET graph_version = EXCLUDED.graph_version,
                   inventory_version = EXCLUDED.inventory_version""",
            ("osm-campus-walk", "campus-database"),
        )
        db.commit()
        counts = db.execute(
            """SELECT
                 (SELECT count(*) FROM forge_routing_pilot.edges) AS edges,
                 (SELECT count(*) FROM forge_routing_pilot.entrances) AS entrances,
                 (SELECT count(*) FROM forge_routing_pilot.destinations) AS destinations"""
        ).fetchone()
    print(json.dumps({
        "edges": counts[0], "entrances": counts[1], "destinations": counts[2],
        "routing": urlparse(routing_dsn).hostname,
    }))


if __name__ == "__main__":
    main()
