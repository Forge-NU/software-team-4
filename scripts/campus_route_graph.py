"""Build the Richards/Hayden surface graph from the saved QGIS layers."""

import json
import math
import sqlite3
from collections import defaultdict
from contextlib import closing
from hashlib import sha256
from itertools import pairwise

from pyproj import Transformer
from shapely import from_wkb
from shapely.geometry import LineString, Point

# Checked against the saved geometry. The five additions have blank to_entrance_id fields.
# Each value is the surface way and, where needed, the existing drawn approach.
ATTACHMENTS = {
    "ENT_HAYDEN_01": ("OSM_WAY_666138915", "PATH_b10df629c824465b8390e9c8abbd57e5"),
    "ENT_HAYDEN_02": ("OSM_WAY_102665157", "PATH_37e54f9ebfd6492d8ce1199f09f9a912"),
    "ENT_HAYDEN_03": ("OSM_WAY_680356307", None),
    "ENT_HAYDEN_RICHARDS_02": (
        "OSM_WAY_666138916",
        "PATH_829ba66fe6ac4e97a4e02337f3484273",
    ),
    "ENT_RICHARDS_01": ("OSM_WAY_680356310", None),
    "ENT_RICHARDS_02": ("OSM_WAY_220488898", "PATH_a7f6e4f7d9334728b77f083857df4cab"),
    "ENT_RICHARDS_03": ("OSM_WAY_829947866", "PATH_63e67f5888904811afdd3035b1d0e081"),
    "ENT_RICHARDS_HAYDEN_ACCESS_01": ("OSM_WAY_1207473452", None),
}
# Only reconcile tiny rounding differences at the named junctions.
JOIN_TOLERANCE_M = 0.01
PUBLIC_OR_UNKNOWN = (None, "", "unknown", "public")
OSM_WALKABLE = (None, "", "yes", "designated", "permissive")
TUNNEL_FILE = "hayden-snell-tunnel.gpkg"
TUNNEL_BUILDINGS = {"BLDG_HAYDEN", "BLDG_SNELL"}


def read_layer(directory, filename, layer, key, kind, srid):
    """Read the named simple XY layer, unwrapping standard GeoPackage WKB."""
    uri = (directory / filename).resolve().as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN")
        metadata = db.execute(
            """SELECT column_name, geometry_type_name, srs_id, z, m
               FROM gpkg_geometry_columns WHERE table_name = ?""",
            (layer,),
        ).fetchone()
        if metadata is None or tuple(metadata) != ("geom", kind.upper(), srid, 0, 0):
            raise ValueError(
                f"{filename}: expected XY {kind} layer {layer} in EPSG:{srid}"
            )

        features = {}
        for row in db.execute(f"SELECT * FROM {layer} ORDER BY {key}"):
            feature = dict(row)
            identity = feature[key]
            if not identity or identity in features:
                raise ValueError(f"{layer}: missing or duplicate {key}: {identity!r}")
            blob = feature.pop("geom")
            if not blob or len(blob) < 8 or blob[:3] != b"GP\x00":
                raise ValueError(f"{identity}: missing or invalid GeoPackage geometry")
            flags = blob[3]
            envelope = (flags >> 1) & 7
            byte_order = "little" if flags & 1 else "big"
            geometry_srid = int.from_bytes(blob[4:8], byte_order, signed=True)
            if envelope > 4 or flags & 0xF0 or geometry_srid != srid:
                raise ValueError(
                    f"{identity}: expected standard nonempty EPSG:{srid} geometry"
                )
            envelope_bytes = (0, 32, 48, 48, 64)[envelope]
            geometry = from_wkb(blob[8 + envelope_bytes :])
            if (
                geometry.geom_type != kind
                or geometry.is_empty
                or geometry.has_z
                or geometry.has_m
                or not geometry.is_valid
            ):
                raise ValueError(f"{identity}: expected valid nonempty XY {kind}")
            if not all(math.isfinite(value) for xy in geometry.coords for value in xy):
                raise ValueError(f"{identity}: nonfinite coordinates")
            features[identity] = (feature, geometry)
        return features


def is_surface_walk(attributes):
    tags = json.loads(attributes["osm_tags_json"] or "{}")
    return (
        attributes["highway"] in ("footway", "path", "pedestrian", "steps")
        and all(
            attributes[key] in (None, "", "no", "0")
            for key in ("bridge", "tunnel", "level", "layer")
        )
        and attributes["osm_access"] in OSM_WALKABLE
        and attributes["osm_foot"] in OSM_WALKABLE
        and tags.get("oneway:foot") in (None, "no")
        and attributes["access_rule"] in PUBLIC_OR_UNKNOWN
        and attributes["record_state"] != "retired"
    )


def connect_to_walk(walk, point, cuts, description):
    if walk.distance(point) > JOIN_TOLERANCE_M:
        raise ValueError(
            f"{description}: gap exceeds {JOIN_TOLERANCE_M:g} m; review it in QGIS"
        )
    vertex = min(walk.coords, key=lambda xy: math.dist(point.coords[0], xy))
    if math.dist(point.coords[0], vertex) <= JOIN_TOLERANCE_M:
        return vertex
    measure = walk.project(point)
    junction = walk.interpolate(measure).coords[0]
    cuts[measure] = junction
    return junction


def inventory_buildings(inventory):
    buildings = {row["building_id"] for row in inventory["buildings"]}
    entrances = {row["entrance_id"]: set() for row in inventory["entrances"]}
    if len(entrances) != len(inventory["entrances"]):
        raise ValueError("Inventory contains duplicate entrance IDs")
    for link in inventory["entrance_building_access"]:
        entrance_id, building_id = link["entrance_id"], link["building_id"]
        if entrance_id not in entrances or building_id not in buildings:
            raise ValueError(
                f"Invalid inventory association: {entrance_id} / {building_id}"
            )
        entrances[entrance_id].add(building_id)
    return {key: sorted(value) for key, value in sorted(entrances.items())}


def align_line(line, start, end, label):
    """Use the authored direction and reconcile only rounding at its endpoints."""
    coords = list(line.coords)
    if (
        line.length <= 0
        or Point(coords[0]).distance(Point(start)) > JOIN_TOLERANCE_M
        or Point(coords[-1]).distance(Point(end)) > JOIN_TOLERANCE_M
    ):
        raise ValueError(
            f"{label}: line endpoints must snap to the named points in order"
        )
    coords[0], coords[-1] = start, end
    result = LineString(coords)
    if result.length <= 0:
        raise ValueError(f"{label}: line has zero length")
    return result


def load_tunnel(directory):
    if not (directory / TUNNEL_FILE).exists():
        return [], []
    tunnels = read_layer(
        directory, TUNNEL_FILE, "tunnel_paths", "path_id", "LineString", 26986
    )
    if not tunnels:
        return [], []
    portals = read_layer(
        directory, TUNNEL_FILE, "tunnel_portals", "portal_id", "Point", 26986
    )
    if (
        len(portals) != 2
        or {attrs["building_id"] for attrs, _ in portals.values()} != TUNNEL_BUILDINGS
        or len(tunnels) != 1
    ):
        raise ValueError(
            "Expected one portal per Hayden and Snell, and one tunnel path"
        )

    rows = []
    for portal_id, (attrs, _) in portals.items():
        name = (attrs["label"] or "").strip()
        if not name:
            raise ValueError(f"{portal_id}: enter a portal label")
        rows.append((portal_id, attrs["building_id"], name))

    ((path_id, (attrs, line)),) = tunnels.items()
    start, end = attrs["from_portal"], attrs["to_portal"]
    if {start, end} != portals.keys():
        raise ValueError(
            f"{path_id}: name both pilot portals in the direction the line was drawn"
        )
    line = align_line(
        line, portals[start][1].coords[0], portals[end][1].coords[0], path_id
    )
    return rows, [(path_id, start, end, line.wkb_hex)]


def snell_approaches(directory, additions, walks, project):
    filename = "snell-exterior-entrances.gpkg"
    if not (directory / filename).exists():
        return {}
    doors = read_layer(
        directory, filename, "snell_exterior_entrances", "entrance_id", "Point", 4326
    )
    by_door = defaultdict(list)
    for path_id, (attrs, line) in additions.items():
        if (
            attrs["purpose"] == "entrance_approach"
            and attrs["access_rule"] in PUBLIC_OR_UNKNOWN
            and attrs["record_state"] != "retired"
            and attrs["to_entrance_id"] in doors
        ):
            by_door[attrs["to_entrance_id"]].append((path_id, line))
    attachments = {}
    for door_id, (attrs, geom) in doors.items():
        door = Point(project.transform(*geom.coords[0], errcheck=True))
        matches = by_door[door_id]
        if len(matches) > 1:
            raise ValueError(f"{door_id}: expected one saved approach")
        if not matches:
            # The ramp doorway is 42 cm from this reviewed walkway. The
            # separate ramp illustration is excluded from the graph.
            walk_id = "OSM_WAY_220481317"
            if door_id == "ENT_SNELL_ACCESS_01" and walk_id in walks:
                walk = walks[walk_id]
                gap = walk.distance(door)
                if gap <= 0.5:
                    contact = walk.interpolate(walk.project(door))
                    attachments[door_id] = (
                        walk_id,
                        door_id + ":threshold",
                        LineString((contact, door)) if gap > JOIN_TOLERANCE_M else None,
                        door.coords[0],
                        attrs.get("approach_type"),
                    )
            continue
        path_id, line = matches[0]
        coords = list(line.coords)
        if door.distance(Point(coords[0])) <= JOIN_TOLERANCE_M:
            coords.reverse()
        if door.distance(Point(coords[-1])) > JOIN_TOLERANCE_M:
            raise ValueError(f"{path_id}: approach must reach {door_id}")
        start = Point(coords[0])
        candidates = [
            key
            for key, walk in walks.items()
            if walk.distance(start) <= JOIN_TOLERANCE_M
        ]
        if not candidates:
            raise ValueError(f"{path_id}: approach must start on a mapped walking path")
        if len(candidates) > 1 and not all(
            coords[0] in walks[key].coords for key in candidates
        ):
            raise ValueError(
                f"{path_id}: approach starts at an ambiguous walking path crossing"
            )
        attachments[door_id] = (
            candidates[0],
            path_id,
            LineString(coords),
            door.coords[0],
            attrs.get("approach_type"),
        )
    return attachments


def build_graph(directory, inventory):
    walking = read_layer(
        directory,
        "campus-walking-edits.gpkg",
        "walking_edits",
        "path_id",
        "LineString",
        26986,
    )
    additions = read_layer(
        directory,
        "campus-path-additions.gpkg",
        "campus_path_additions",
        "path_id",
        "LineString",
        26986,
    )
    doors = read_layer(
        directory,
        "campus-entrance-edits.gpkg",
        "entrance_edits",
        "entrance_id",
        "Point",
        4326,
    )
    walks = {
        key: geom for key, (attrs, geom) in walking.items() if is_surface_walk(attrs)
    }
    served = inventory_buildings(inventory)
    project = Transformer.from_crs(4326, 26986, always_xy=True)
    vertices = {}
    edges = []
    attached = {}
    cuts = defaultdict(dict)

    def vertex_id(key):
        return vertices.setdefault(key, len(vertices) + 1)

    for door_id, (walk_id, approach_id) in ATTACHMENTS.items():
        if (
            door_id not in doors
            or walk_id not in walks
            or (approach_id and approach_id not in additions)
        ):
            raise ValueError(
                f"{door_id}: missing reviewed doorway, walking way or approach"
            )
        attrs, door = doors[door_id]
        if sorted(json.loads(attrs["building_ids"])) != served.get(door_id):
            raise ValueError(
                f"{door_id}: QGIS building associations disagree with the inventory"
            )
        lon, lat = door.coords[0]
        door_point = Point(project.transform(lon, lat, errcheck=True))
        if approach_id is None:
            junction = connect_to_walk(
                walks[walk_id], door_point, cuts[walk_id], door_id
            )
            attached[door_id] = vertex_id(junction)
            continue

        attrs, approach = additions[approach_id]
        if (
            attrs["to_entrance_id"] not in (None, "", door_id)
            or attrs["purpose"] not in (None, "", "entrance_approach")
            or attrs["access_rule"] not in PUBLIC_OR_UNKNOWN
            or attrs["record_state"] == "retired"
        ):
            raise ValueError(
                f"{approach_id}: approach attributes conflict with the reviewed attachment"
            )
        coords = list(approach.coords)
        matches = [
            i
            for i in (0, -1)
            if door_point.distance(Point(coords[i])) <= JOIN_TOLERANCE_M
        ]
        if len(matches) != 1:
            raise ValueError(
                f"{approach_id}: expected exactly one endpoint on {door_id}"
            )
        if matches[0] == 0:
            coords.reverse()
        junction = connect_to_walk(
            walks[walk_id], Point(coords[0]), cuts[walk_id], approach_id
        )
        coords[0], coords[-1] = junction, door_point.coords[0]
        # The doorway is a terminal vertex even if another line happens to cross it.
        attached[door_id] = vertex_id(door_id)
        edges.append(
            (
                vertex_id(junction),
                attached[door_id],
                approach_id,
                LineString(coords).wkb_hex,
            )
        )

    approach_types = {}
    for door_id, (walk_id, path_id, line, door, kind) in snell_approaches(
        directory, additions, walks, project
    ).items():
        if "BLDG_SNELL" not in served.get(door_id, []):
            raise ValueError(f"{door_id}: missing Snell inventory association")
        approach_types[door_id] = kind
        start = line.coords[0] if line is not None else door
        junction = connect_to_walk(walks[walk_id], Point(start), cuts[walk_id], path_id)
        if line is None:
            attached[door_id] = vertex_id(junction)
            continue
        line = align_line(line, junction, door, path_id)
        attached[door_id] = vertex_id(door_id)
        edges.append((vertex_id(junction), attached[door_id], path_id, line.wkb_hex))

    portals, tunnel = load_tunnel(directory)

    for path_id, walk in walks.items():
        coords = list(walk.coords)
        measure = 0.0
        points = [(measure, coords[0])]
        for start, end in pairwise(coords):
            measure += math.dist(start, end)
            points.append((measure, end))
        points.extend(cuts[path_id].items())
        points.sort()
        for (_, start), (_, end) in pairwise(points):
            if start != end:
                edges.append(
                    (
                        vertex_id(start),
                        vertex_id(end),
                        path_id,
                        LineString((start, end)).wkb_hex,
                    )
                )

    entrances = [
        (key, buildings, attached.get(key), approach_types.get(key))
        for key, buildings in served.items()
    ]
    version_data = json.dumps(
        [inventory["inventoryVersion"], entrances, edges, portals, tunnel],
        separators=(",", ":"),
    )
    graph_version = "sha256:" + sha256(version_data.encode()).hexdigest()
    return graph_version, entrances, edges, portals, tunnel
