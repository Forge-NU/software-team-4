"""Refresh Explore from Northeastern's public ArcGIS campus layers."""

import argparse
import json
import re
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

ROOT = "https://services5.arcgis.com/S8KZ4xiwVgqpYP63/ArcGIS/rest/services/"
LAYERS = {
    "Buildings_Boston_FamilyHub": (0, "building"),
    "AllGenderRestrooms": (0, "restroom"),
    "LactationRooms": (0, "wellness"),
    "BottleFillingStations": (0, "water"),
    "StudentStudySpaces": (11, "study"),
}


def key(name):
    return re.sub(r"[^a-z0-9]", "", (name or "").lower())


def fetch(item):
    layer, (index, category) = item
    url = f"{ROOT}{layer}/FeatureServer/{index}"
    rows = []
    while True:
        args = urlencode(
            dict(
                f="json",
                where="1=1",
                outFields="*",
                returnGeometry="false",
                orderByFields="OBJECTID",
                resultOffset=len(rows),
                resultRecordCount=500,
            )
        )
        with urlopen(f"{url}/query?{args}", timeout=20) as result:
            page = json.load(result)
        rows.extend(f["attributes"] for f in page["features"])
        if not page.get("exceededTransferLimit"):
            return category, url, rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("ready", type=Path)
    args = parser.parse_args()
    buildings = json.loads((args.ready / "Buildings.json").read_bytes())
    entrances = json.loads((args.ready / "entrances.geojson").read_bytes())["features"]
    codes = defaultdict(Counter)
    for entrance in entrances:
        p = entrance["properties"]
        for bid in p["buildings"]:
            if p.get("facility"):
                codes[bid][p["facility"]] += 1
    with ThreadPoolExecutor() as pool:
        layers = list(pool.map(fetch, LAYERS.items()))
    _, source, official = layers[0]
    codes_to_ids = {}
    profiles = {}
    evidence = ["Name", "Name_Long", "Address"]
    for b in buildings:
        bid = b["building_id"]
        exact = {key(b.get("name")), key(b.get("address"))} - {""}
        by_name = [r for r in official if exact & {key(r.get(f)) for f in evidence}]
        match_code = codes[bid].most_common(1)
        by_code = [
            r for r in official if match_code and r["Facility_ID"] == match_code[0][0]
        ]
        choices = [r for r in by_name if r in by_code] or by_name or by_code
        if len(choices) != 1:
            continue
        r = choices[0]
        code = r["Facility_ID"]
        codes_to_ids.setdefault(code, []).append(bid)
        profiles[bid] = {
            "building_use": r.get("BuildingUse") or r.get("PrimaryUse"),
            "description": r.get("Description"),
            "official_address": r.get("Address"),
            "directory_source": source,
            "places": [],
        }
    for category, url, records in layers[1:]:
        for r in records:
            ids = codes_to_ids.get(r.get("Facility_ID"), [])
            if len(ids) != 1 or r.get("Site_ID") not in (None, "BO", "BOS"):
                continue
            profiles[ids[0]]["places"].append(
                {
                    "place_id": f"NU_{category}_{r['OBJECTID']}",
                    "name": r.get("AmenityType") or category,
                    "category": category,
                    "floor": r.get("FloorName"),
                    "room": r.get("RoomNum"),
                    "hours": r.get("Hours"),
                    "detail": " · ".join(
                        str(r[k])
                        for k in (
                            "Name",
                            "Location",
                            "SpaceType",
                            "AccessType",
                            "Description",
                        )
                        if r.get(k)
                    ),
                    "source": url,
                }
            )
    for code, ids in codes_to_ids.items():
        if len(ids) > 1:
            for bid in ids:
                profiles.pop(bid)
    output = (
        Path(__file__).resolve().parents[1]
        / "backend/app/data/campus/explore-directory.json"
    )
    output.write_text(
        json.dumps(profiles, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(
        f"{len(profiles)} matched buildings, {sum(len(b['places']) for b in profiles.values())} amenities"
    )
    print(
        "Unmatched:",
        ", ".join(b["name"] for b in buildings if b["building_id"] not in profiles),
    )


if __name__ == "__main__":
    main()
