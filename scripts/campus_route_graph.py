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


def connect_to_walk(walk, point, cuts, description, tolerance=JOIN_TOLERANCE_M):
    if walk.distance(point) > tolerance:
        raise ValueError(
            f"{description}: gap exceeds {tolerance:g} m; review it in QGIS"
        )
    vertex = min(walk.coords, key=lambda xy: math.dist(point.coords[0], xy))
    if math.dist(point.coords[0], vertex) <= tolerance:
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
        (key, buildings, attached.get(key)) for key, buildings in served.items()
    ]
    version_data = json.dumps(
        [inventory["inventoryVersion"], entrances, edges], separators=(",", ":")
    )
    graph_version = "sha256:" + sha256(version_data.encode()).hexdigest()
    return graph_version, entrances, edges


def build_graph_from_snapshot(inventory, surface, approaches, tolerance=0.5):
    """Build the pilot graph from the committed WGS84 OpenStreetMap export.

    The QGIS GeoPackages are not in the repo. The saved surface ways are the
    OpenStreetMap footways, and the approach lines are the reviewed door links.
    Coordinates are projected to EPSG:26986 before the same snap used by the
    QGIS loader. ``tolerance`` absorbs export rounding; it is still a snap,
    not a new path.
    """
    from shapely.geometry import shape
    from shapely.ops import transform as project_geometry

    project = Transformer.from_crs(4326, 26986, always_xy=True)

    def to_state_plane(geometry):
        return project_geometry(
            lambda x, y: project.transform(x, y, errcheck=True), geometry
        )

    walks = {}
    for feature in surface["features"]:
        attrs = feature["properties"]
        if is_surface_walk(attrs):
            walks[attrs["path_id"]] = to_state_plane(shape(feature["geometry"]))

    additions = {}
    for feature in approaches["features"]:
        attrs = feature["properties"]
        additions[attrs["path_id"]] = (attrs, to_state_plane(shape(feature["geometry"])))

    served = inventory_buildings(inventory)
    doors = {row["entrance_id"]: row for row in inventory["entrances"]}
    vertices = {}
    edges = []
    attached = {}
    cuts = defaultdict(dict)

    def vertex_id(key):
        return vertices.setdefault(key, len(vertices) + 1)

    for door_id, (walk_id, approach_id) in ATTACHMENTS.items():
        entrance = doors.get(door_id)
        if (
            entrance is None
            or walk_id not in walks
            or (approach_id and approach_id not in additions)
        ):
            raise ValueError(
                f"{door_id}: missing reviewed doorway, walking way or approach"
            )
        door_point = Point(
            project.transform(
                entrance["longitude"], entrance["latitude"], errcheck=True
            )
        )
        if approach_id is None:
            junction = connect_to_walk(
                walks[walk_id], door_point, cuts[walk_id], door_id, tolerance
            )
            attached[door_id] = vertex_id(junction)
            continue

        attrs, approach = additions[approach_id]
        if (
            attrs.get("to_entrance_id") not in (None, "", door_id)
            or attrs.get("purpose") not in (None, "", "entrance_approach")
            or attrs.get("access_rule") not in PUBLIC_OR_UNKNOWN
            or attrs.get("record_state") == "retired"
        ):
            raise ValueError(
                f"{approach_id}: approach attributes conflict with the reviewed attachment"
            )
        coords = list(approach.coords)
        matches = [
            i
            for i in (0, -1)
            if door_point.distance(Point(coords[i])) <= tolerance
        ]
        if len(matches) != 1:
            raise ValueError(
                f"{approach_id}: expected exactly one endpoint on {door_id}"
            )
        if matches[0] == 0:
            coords.reverse()
        junction = connect_to_walk(
            walks[walk_id], Point(coords[0]), cuts[walk_id], approach_id, tolerance
        )
        coords[0], coords[-1] = junction, door_point.coords[0]
        attached[door_id] = vertex_id(door_id)
        edges.append(
            (
                vertex_id(junction),
                attached[door_id],
                approach_id,
                LineString(coords).wkb_hex,
            )
        )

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
        (key, buildings, attached.get(key)) for key, buildings in served.items()
    ]
    version_data = json.dumps(
        [inventory["inventoryVersion"], entrances, edges], separators=(",", ":")
    )
    graph_version = "sha256:" + sha256(version_data.encode()).hexdigest()
    return graph_version, entrances, edges
