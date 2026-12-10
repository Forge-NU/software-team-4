"""Load reviewed QGIS surface topology into the isolated walking pilot."""

import json
import math
from collections import defaultdict
from hashlib import sha256
from itertools import pairwise

from pyproj import Transformer
from shapely.geometry import LineString

# The power plant has no public connector. Three secondary 300 Mass Ave
# doors are kept in the field inventory only.
HELD_DOORS = {"ENT_POWER_PLANT_01", "ENT_300_02", "ENT_300_03", "ENT_300_04"}
PUBLIC = {None, "", "yes", "public", "permissive", "designated", "unknown"}


def digest(value):
    return "sha256:" + sha256(
        json.dumps(value, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def load_sources(directory):
    evidence = json.loads((directory / "routing/evidence/stair_ranges.json").read_bytes())
    layers = {}
    for layer in ("walks", "entrances"):
        name = f"ready/{layer}.geojson"
        raw = (directory / name).read_bytes()
        if sha256(raw).hexdigest() != evidence["input_sha256"][name]:
            raise ValueError(f"{name} changed. Rebuild and review stair ranges before loading.")
        layers[layer] = json.loads(raw)["features"]
    buildings = json.loads((directory / "ready/Buildings.json").read_bytes())
    return layers["walks"], layers["entrances"], buildings, evidence["ranges"]


def classifications(ranges, lengths):
    flags = {}
    for item in ranges:
        key, a, b = item["path_id"], item["first_segment"], item["last_segment"]
        if not 0 <= a <= b < lengths[key]:
            raise ValueError(f"Invalid segment range on {key}")
        decision = item["decision"]
        if decision == "exclude":  # rejected polygon match, not an access restriction
            continue
        if decision not in {"steps", "review"}:
            raise ValueError(f"Unknown decision on {key}")
        for i in range(a, b + 1):
            if (key, i) in flags:
                raise ValueError(f"Overlapping stair decisions on {key} segment {i}")
            flags[key, i] = decision
    return flags


def build_campus(directory):
    paths, points, buildings, ranges = load_sources(directory)
    lengths = {
        f["properties"]["path_id"]: len(f["geometry"]["coordinates"]) - 1 for f in paths
    }
    if len(lengths) != len(paths) or min(lengths.values()) < 1:
        raise ValueError("Duplicate or empty walk")
    flags = classifications(ranges, lengths)
    project = Transformer.from_crs(4326, 26986, always_xy=True)
    vertices, coords = {}, {}
    edges = []
    clear_at = defaultdict(set)

    def vertex(xy):
        # Only explicit shared vertices connect. Never node XY intersections
        # between overpasses, station levels, underpasses or the draft tunnels.
        xy = tuple(xy)
        if xy not in vertices:
            vertices[xy] = len(vertices) + 1
            coords[vertices[xy]] = project.transform(*xy, errcheck=True)
        return vertices[xy]

    for path in paths:
        p = path["properties"]
        key = p["path_id"]
        if path["geometry"]["type"] != "LineString":
            raise ValueError(f"Expected LineString for {key}")
        permitted = (
            all(p.get(k) in PUBLIC for k in ("access_rule", "osm_access", "osm_foot"))
            and p.get("record_state") != "retired"
            and p.get("to_entrance_id") not in HELD_DOORS
        )
        direction = p.get("oneway_foot")
        moving = p.get("conveying")
        if direction not in (None, "no", "yes", "1", "-1") or moving not in (
            None, "no", "forward", "backward", "reversible"
        ):
            raise ValueError(f"Review direction on {key}")
        forward = permitted and direction != "-1" and moving != "backward"
        backward = permitted and direction not in ("yes", "1") and moving != "forward"
        for i, (a, b) in enumerate(pairwise(path["geometry"]["coordinates"])):
            start, end = vertex(a), vertex(b)
            if start == end:
                raise ValueError(f"Zero length on {key} segment {i}")
            geom = LineString((coords[start], coords[end]))
            steps = flags.get((key, i)) == "steps"
            if p.get("highway") == "steps" and not steps:
                raise ValueError(f"Unclassified staircase on {key}")
            review = flags.get((key, i)) == "review" or p.get("osm_wheelchair") == "no"
            elevator = p.get("structure") == "elevator_link"
            edges.append((start, end, key, geom.wkb_hex, i, steps, review, elevator, forward, backward))
            if not steps and not review and forward and backward:
                clear_at[start].add(key)
                clear_at[end].add(key)

    inventory = {
        "source": {"service": "QGIS campus surface review"},
        "buildings": [
            {field: b[field] for field in ("building_id", "name", "longitude", "latitude", "address", "has_bathrooms")}
            for b in buildings
        ],
        "entrances": [],
        "entrance_building_access": [],
    }
    known = {b["building_id"] for b in buildings}
    doors = []
    for feature in points:
        p = feature["properties"]
        key = p["entrance_id"]
        if key in HELD_DOORS:
            continue
        if not p["buildings"] or not set(p["buildings"]) <= known:
            raise ValueError(f"Unknown building association on {key}")
        xy = feature["geometry"]["coordinates"]
        point = project.transform(*xy, errcheck=True)
        matched = [v for v, pt in coords.items() if math.dist(point, pt) <= 0.01]
        if len(matched) != 1:
            raise ValueError(f"{key} needs one explicit graph vertex within 1 cm")
        v = matched[0]
        approach = p["approach_type"]
        paths_here = set(p["approach_ids"].split(" | "))
        # A mixed landing is usable only through a separately mapped alternative.
        avoid_ok = (
            approach in ("level", "ramp", "mixed")
            and (approach != "mixed" or len(paths_here) >= 2)
            and bool(clear_at[v] & paths_here)
        )
        doors.append((key, p["buildings"], v, approach, avoid_ok))
        inventory["entrances"].append({
            "entrance_id": key, "name": p["name"], "approach_type": approach,
            "longitude": xy[0], "latitude": xy[1],
            "step_free_status": "no" if approach == "steps" else "unknown",
            "verification_status": "unverified",
        })
        for building in p["buildings"]:
            inventory["entrance_building_access"].append(
                {"entrance_id": key, "building_id": building}
            )
    inventory["inventoryVersion"] = digest(inventory)
    version = digest([inventory["inventoryVersion"], doors, edges])
    return inventory, (version, doors, edges, [], [])
