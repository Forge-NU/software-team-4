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


def merge_explore(directory: dict, manual: dict) -> dict:
    """Hand-written notes add to a building. They do not replace its directory amenities."""
    merged = {key: value for key, value in directory.items()}
    for building_id, profile in manual.items():
        current = merged.get(building_id)
        if not isinstance(current, dict):
            merged[building_id] = profile
            continue
        places = list(current.get("places") or [])
        seen = {place.get("place_id") for place in places}
        for place in profile.get("places") or []:
            if place.get("place_id") not in seen:
                places.append(place)
                seen.add(place.get("place_id"))
        overlay = {key: value for key, value in profile.items() if key != "places"}
        merged[building_id] = {**current, **overlay, "places": places}
    return merged


@lru_cache(maxsize=1)
def campus_data() -> dict:
    def read(name: str) -> dict:
        return json.loads((DATA / name).read_text(encoding="utf-8"))

    return {
        "inventory": read("inventory.json"),
        "places": read("places.json"),
        "directory_places": read("directory-places.json"),
        "explore": merge_explore(read("explore-directory.json"), read("explore-manual.json")),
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
    inventory: dict,
    building: dict,
    entrance_ids: set[str] | None = None,
    entrance_coordinates: dict[str, list[float]] | None = None,
    entrance_approach_types: dict[str, str] | None = None,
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
        longitude, latitude = (entrance_coordinates or {}).get(
            entrance_id, (entrance["longitude"], entrance["latitude"])
        )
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
                    "approach_type": (entrance_approach_types or {}).get(
                        entrance_id, entrance.get("approach_type")
                    ),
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
