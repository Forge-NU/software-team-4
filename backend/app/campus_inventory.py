"""Read the validated, versioned campus export; no frontend Airtable credentials.

Name resolution and doorway joins port src/inventory.mjs from the authored
QGIS/Airtable adapter. The committed snapshot is explicit, not a live sync.
"""

import json
import math
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException

DATA = Path(__file__).parent / "data" / "campus"


def lookup_key(value: str) -> str:
    normalized = "".join(
        character
        for character in unicodedata.normalize("NFKD", value)
        if not unicodedata.category(character).startswith("M")
    )
    normalized = re.sub("['\u2018\u2019\u02bc\uff07]", "", normalized).lower()
    return " ".join("".join(c if c.isalnum() else " " for c in normalized).split())


def resolve_building(inventory: dict, query: str) -> dict:
    if not query.strip():
        raise HTTPException(422, "A building name or stable ID is required.")
    exact = [b for b in inventory["buildings"] if b["building_id"] == query.strip()]
    if len(exact) == 1:
        return exact[0]
    key = lookup_key(query)
    matches = [
        building
        for building in inventory["buildings"]
        if key in (lookup_key(building["name"]), lookup_key(building["building_id"]))
    ]
    if len(matches) == 1:
        return matches[0]
    raise HTTPException(
        409 if matches else 404,
        {
            "code": "ambiguous_building" if matches else "unknown_building",
            "message": (
                "The name matches multiple records; use a stable building ID."
                if matches
                else "No building matches the requested name or stable ID."
            ),
            "candidates": [
                {"id": b["building_id"], "name": b["name"]}
                for b in (matches or inventory["buildings"])
            ],
        },
    )


@lru_cache(maxsize=1)
def campus_data() -> dict:
    def read(name: str) -> dict:
        return json.loads((DATA / name).read_text(encoding="utf-8"))

    return {
        "inventory": read("inventory.json"),
        "places": read("places.json"),
        "manifest": read("manifest.json"),
        "overlays": {
            "approaches": read("approaches.geojson"),
            "illustrations": read("illustrations.geojson"),
            "surface_ways": read("surface-ways.geojson"),
        },
    }


def select_command(command: str) -> dict:
    parts = command.strip().split(maxsplit=1)
    if not parts or parts[0].lower() not in ("/entrances", "/enterances"):
        raise HTTPException(422, "Unknown command. Use /entrances <building>.")
    if len(parts) != 2 or not parts[1].strip():
        raise HTTPException(422, "Use /entrances <building>, for example /entrances Richards_Hall.")
    # Balanced outer quotes also make shell/REPL copy-paste interchangeable.
    query = parts[1].strip()
    if len(query) > 1 and query[0] == query[-1] and query[0] in ('"', "'"):
        query = query[1:-1]
    inventory = campus_data()["inventory"]
    return building_selection(inventory, resolve_building(inventory, query))


def building_selection(
    inventory: dict, building: dict, entrance_ids: set[str] | None = None
) -> dict:
    longitude, latitude = building.get("longitude"), building.get("latitude")
    if not all(
        isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
        for value in (longitude, latitude)
    ) or not (-180 <= longitude <= 180 and -85.05112878 <= latitude <= 85.05112878):
        raise HTTPException(
            422,
            {
                "code": "invalid_building_coordinates",
                "message": (
                    f"{building['name']} needs valid building longitude/latitude within the map's "
                    "Web Mercator coverage. Correct the Buildings coordinates and publish a "
                    "validated inventory snapshot before centering this building."
                ),
            },
        )
    building_center = [longitude, latitude]
    names = {b["building_id"]: b["name"] for b in inventory["buildings"]}
    served = {e["entrance_id"]: set() for e in inventory["entrances"]}
    for link in inventory["entrance_building_access"]:
        served[link["entrance_id"]].add(link["building_id"])
    features = []
    for entrance in sorted(inventory["entrances"], key=lambda e: e["entrance_id"]):
        entrance_id = entrance["entrance_id"]
        buildings = sorted(served[entrance_id])
        if building["building_id"] not in buildings or (
            entrance_ids is not None and entrance_id not in entrance_ids
        ):
            continue
        longitude, latitude = entrance["longitude"], entrance["latitude"]
        if not all(
            isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
            for value in (longitude, latitude)
        ) or not (-180 <= longitude <= 180 and -90 <= latitude <= 90):
            continue
        features.append(
            {
                "type": "Feature",
                "id": entrance["entrance_id"],
                "geometry": {"type": "Point", "coordinates": [longitude, latitude]},
                "properties": {
                    **{k: v for k, v in entrance.items() if k not in ("longitude", "latitude")},
                    "building_ids": buildings,
                    "building_names": [names[identifier] for identifier in buildings],
                },
            }
        )
    if not features:
        raise HTTPException(422, "The building has no located entrance points in this snapshot.")
    longitudes = [f["geometry"]["coordinates"][0] for f in features]
    latitudes = [f["geometry"]["coordinates"][1] for f in features]
    bounds = [min(longitudes), min(latitudes), max(longitudes), max(latitudes)]
    return {
        "building": {"id": building["building_id"], "name": building["name"], "center": building_center},
        "entrances": {"type": "FeatureCollection", "features": features, "bbox": bounds},
        "bounds": bounds,
        "source": {
            **inventory["source"],
            "inventoryVersion": inventory["inventoryVersion"],
            "mode": "committed_snapshot",
        },
    }


# Hayden Hall and Richards Hall are the Airtable buildings that currently have
# reviewed OpenStreetMap walking geometry. Other inventory rows stay out of the
# default map until they have the same entrance and path data.
ROUTED_BUILDING_IDS = ("BLDG_HAYDEN", "BLDG_RICHARDS")


def _place_feature(
    feature_id: str,
    name: str,
    kind: str,
    longitude: float,
    latitude: float,
    building_id: str,
    extra: dict | None = None,
) -> dict:
    properties = {"id": feature_id, "name": name, "kind": kind, "building_id": building_id}
    if extra:
        properties.update(extra)
    return {
        "type": "Feature",
        "id": feature_id,
        "geometry": {"type": "Point", "coordinates": [longitude, latitude]},
        "properties": properties,
    }


def _lines_only(collection: dict) -> dict:
    """Keep features a line layer can draw. A point in that layer logs an invalid-geometry warning."""
    features = []
    for feature in collection.get("features", []):
        geometry = feature.get("geometry") or {}
        coordinates = geometry.get("coordinates")
        if geometry.get("type") != "LineString" or not isinstance(coordinates, list) or len(coordinates) < 2:
            continue
        features.append(
            {
                "type": "Feature",
                "id": feature.get("id"),
                "properties": feature.get("properties") or {},
                "geometry": {"type": "LineString", "coordinates": coordinates},
            }
        )
    return {"type": "FeatureCollection", "features": features}


def campus_overview() -> dict:
    """Buildings, places, doors, and OpenStreetMap paths for the default map."""
    data = campus_data()
    inventory = data["inventory"]
    by_id = {building["building_id"]: building for building in inventory["buildings"]}
    buildings = [by_id[building_id] for building_id in ROUTED_BUILDING_IDS if building_id in by_id]
    if len(buildings) != len(ROUTED_BUILDING_IDS):
        raise HTTPException(500, "The campus snapshot is missing Hayden Hall or Richards Hall.")

    features = []
    seen: set[str] = set()
    for building in buildings:
        for feature in building_selection(inventory, building)["entrances"]["features"]:
            if feature["id"] in seen:
                continue
            seen.add(feature["id"])
            features.append(feature)

    longitudes = [feature["geometry"]["coordinates"][0] for feature in features]
    latitudes = [feature["geometry"]["coordinates"][1] for feature in features]
    for building in buildings:
        longitudes.append(building["longitude"])
        latitudes.append(building["latitude"])
    bounds = [min(longitudes), min(latitudes), max(longitudes), max(latitudes)]
    center = [
        sum(building["longitude"] for building in buildings) / len(buildings),
        sum(building["latitude"] for building in buildings) / len(buildings),
    ]
    source = {
        **inventory["source"],
        "inventoryVersion": inventory["inventoryVersion"],
        "mode": "committed_snapshot",
    }
    destinations = [
        {
            "id": building["building_id"],
            "name": building["name"],
            "kind": "building",
            "building_id": building["building_id"],
        }
        for building in buildings
    ]
    place_features = [
        _place_feature(
            building["building_id"],
            building["name"],
            "building",
            building["longitude"],
            building["latitude"],
            building["building_id"],
        )
        for building in buildings
    ]
    for place in data["places"]:
        building = by_id.get(place["building_id"])
        if place["building_id"] not in ROUTED_BUILDING_IDS or building is None:
            continue
        category = place.get("category")
        destinations.append(
            {
                "id": place["place_id"],
                "name": place["name"],
                "kind": "place",
                "building_id": place["building_id"],
                "category": category,
            }
        )
        # Nudge the place off the building dot so both labels stay readable.
        place_features.append(
            _place_feature(
                place["place_id"],
                place["name"],
                "place",
                building["longitude"],
                building["latitude"] + 0.00015,
                place["building_id"],
                {
                    "category": category,
                    "dining_hall": bool(place.get("dining_hall")),
                    "accepts_dining_dollars": bool(place.get("accepts_dining_dollars")),
                },
            )
        )

    return {
        "source": source,
        "destinations": destinations,
        "places": {"type": "FeatureCollection", "features": place_features},
        "selection": {
            "building": {
                "id": "CAMPUS_HAYDEN_RICHARDS",
                "name": "Hayden Hall and Richards Hall",
                "center": center,
            },
            "entrances": {"type": "FeatureCollection", "features": features, "bbox": bounds},
            "bounds": bounds,
            "source": source,
        },
        "overlays": {name: _lines_only(collection) for name, collection in data["overlays"].items()},
    }
