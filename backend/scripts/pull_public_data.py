"""Pull public building and dining data into CSV files for review.

Run from backend/:

    python -m scripts.pull_public_data

Writes data/scraped/buildings.csv and data/scraped/dining_locations.csv. Read them, fix or delete
rows that look wrong, then load them with `python -m scripts.load_public_data`. Any row with
something in the notes column needs a closer look.

scripts/README.md lists where the data comes from and why each source is OK to use.
"""

import csv
import math
import re
import sys
from datetime import date
from pathlib import Path

import httpx
from bs4 import BeautifulSoup

from scripts.opening_hours import parse_opening_hours

USER_AGENT = "campus-nav student project (https://github.com/Forge-NU/software-team-4)"
HUSKY_CARD_DINING_URL = "https://huskycard.northeastern.edu/dining-halls"
# The main public server is often busy, so the second one is a backup.
OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
OUT_DIR = Path(__file__).resolve().parents[1] / "data" / "scraped"

# Everything inside OpenStreetMap's outline of the Northeastern campus: buildings with a name,
# plus places to eat (for their exact spot and hours).
OVERPASS_QUERY = """
[out:json][timeout:60];
area["amenity"="university"]["name"="Northeastern University"]->.campus;
(
  way(area.campus)["building"]["name"];
  relation(area.campus)["building"]["name"];
  nwr(area.campus)["amenity"~"^(cafe|restaurant|fast_food|food_court)$"];
);
out center tags;
"""

# Building names the Husky Card page uses that OpenStreetMap spells out in full.
BUILDING_ALIASES = {
    "exp": "Northeastern EXP",
    "isec": "Interdisciplinary Science & Engineering Complex",
    "marino center": "Roger M. and Michelle S. Marino Recreation Center",
}

# A place to eat in OpenStreetMap only counts as the same spot if it's this close to the building.
MAX_DISTANCE_METERS = 100

BUILDING_FIELDS = ["name", "latitude", "longitude", "source_url", "pulled_at"]
DINING_FIELDS = [
    "name",
    "building",
    "latitude",
    "longitude",
    "accepts_dining_dollars",
    "accepts_husky_dollars",
    "opening_hours",
    "source_url",
    "location_source_url",
    "pulled_at",
    "notes",
]


class PullError(Exception):
    pass


def normalize(name: str) -> str:
    """Lowercase, '&' as 'and', no punctuation, so 'D’Angelo’s' matches "D'Angelos"."""
    name = name.lower().replace("&", "and")
    return " ".join(re.sub(r"[^a-z0-9 ]", "", name).split())


def fetch_osm() -> list[dict]:
    errors = []
    for url in OVERPASS_URLS:
        try:
            response = httpx.post(
                url,
                data={"data": OVERPASS_QUERY},
                headers={"User-Agent": USER_AGENT},
                timeout=120,
            )
        except httpx.HTTPError as exc:
            errors.append(f"{url}: {exc}")
            continue
        if response.status_code == 200:
            return response.json()["elements"]
        errors.append(f"{url}: HTTP {response.status_code}")
    raise PullError("OpenStreetMap didn't answer. " + "; ".join(errors))


def fetch_husky_card_page() -> str:
    response = httpx.get(
        HUSKY_CARD_DINING_URL,
        headers={"User-Agent": USER_AGENT},
        timeout=30,
        follow_redirects=True,
    )
    if response.status_code != 200:
        raise PullError(f"{HUSKY_CARD_DINING_URL} returned HTTP {response.status_code}")
    return response.text


def osm_url(element: dict) -> str:
    return f"https://www.openstreetmap.org/{element['type']}/{element['id']}"


def coordinates(element: dict) -> tuple[float, float]:
    # Nodes have their own lat/lon. Buildings get a center point from `out center`.
    point = element.get("center", element)
    return round(point["lat"], 6), round(point["lon"], 6)


def distance_meters(a: tuple[float, float], b: tuple[float, float]) -> float:
    # Flat-earth math is plenty accurate across one campus.
    dy = (a[0] - b[0]) * 111_320
    dx = (a[1] - b[1]) * 111_320 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def buildings_from_osm(elements: list[dict], pulled_at: str) -> list[dict]:
    rows = {}
    for element in elements:
        tags = element.get("tags", {})
        if "building" not in tags or "name" not in tags:
            continue
        key = normalize(tags["name"])
        if key in rows:
            print(
                f"  Skipping a second building named {tags['name']} ({osm_url(element)})"
            )
            continue
        latitude, longitude = coordinates(element)
        rows[key] = {
            "name": tags["name"],
            "latitude": latitude,
            "longitude": longitude,
            "source_url": osm_url(element),
            "pulled_at": pulled_at,
        }
    return sorted(rows.values(), key=lambda row: row["name"])


def food_places_from_osm(elements: list[dict]) -> list[dict]:
    return [
        {
            "name": e["tags"]["name"],
            "coordinates": coordinates(e),
            "opening_hours": e["tags"].get("opening_hours", ""),
            "url": osm_url(e),
        }
        for e in elements
        if "amenity" in e.get("tags", {}) and "name" in e["tags"]
    ]


def parse_listing(text: str) -> tuple[str, list[str]]:
    """ "Dunkin' (Hayden Hall, Shillman Hall)" -> ("Dunkin'", ["Hayden Hall", "Shillman Hall"])."""
    text = " ".join(text.split())
    # Notes about prices, like "($14/meal swipe)", aren't buildings.
    notes = [n for n in re.findall(r"\(([^)]*)\)", text) if "meal" not in n]
    name = re.sub(r"\([^)]*\)", "", text).strip(" *+")
    name = " ".join(name.split())
    name = name[0].upper() + name[1:]

    buildings = [b.strip() for note in notes for b in note.split(",")]
    if not buildings and " at " in name:
        # "Equator Coffees at Snell Library"
        buildings = [name.split(" at ", 1)[1]]
    return name, buildings or [""]


def parse_dining_page(html: str) -> list[dict]:
    """The Boston dining spots on the Husky Card page, with what each one accepts.

    The page has a section per kind of location. Each section starts with a heading and a line
    saying what it accepts, then lists locations by campus. "+" marks places that only take meal
    swipes, so they don't accept Dining Dollars or Husky Dollars.
    """
    soup = BeautifulSoup(html, "html.parser")
    listings = []
    for heading in soup.find_all("h3"):
        payment_note = heading.find_next_sibling("p")
        boston = next(
            (
                h4
                for h4 in heading.find_next_siblings("h4")
                if "Boston Campus" in h4.get_text()
            ),
            None,
        )
        if payment_note is None or boston is None:
            continue
        accepts = payment_note.get_text(" ")
        for item in boston.find_next_sibling("ul").find_all("li"):
            text = item.get_text(" ")
            swipes_only = "+" in text
            name, buildings = parse_listing(text)
            for building in buildings:
                listings.append(
                    {
                        "name": name,
                        "building": building,
                        "accepts_dining_dollars": "Dining Dollars" in accepts
                        and not swipes_only,
                        "accepts_husky_dollars": "Husky Dollars" in accepts
                        and not swipes_only,
                    }
                )
    return listings


def find_building(name: str, buildings: list[dict]) -> dict | None:
    name = BUILDING_ALIASES.get(name.lower(), name)
    return next((b for b in buildings if normalize(b["name"]) == normalize(name)), None)


def find_food_place(
    name: str, near: tuple[float, float], places: list[dict]
) -> dict | None:
    matches = [
        p
        for p in places
        if normalize(p["name"]) == normalize(name)
        and distance_meters(p["coordinates"], near) <= MAX_DISTANCE_METERS
    ]
    return min(
        matches, key=lambda p: distance_meters(p["coordinates"], near), default=None
    )


def dining_rows(
    listings: list[dict], buildings: list[dict], places: list[dict], pulled_at: str
) -> list[dict]:
    rows = []
    for listing in listings:
        row = {
            **listing,
            "latitude": "",
            "longitude": "",
            "opening_hours": "",
            "source_url": HUSKY_CARD_DINING_URL,
            "location_source_url": "",
            "pulled_at": pulled_at,
            "notes": "",
        }
        building = find_building(listing["building"], buildings)
        if building is None:
            row["notes"] = (
                f"Building {listing['building']!r} not found in OpenStreetMap, "
                "so there are no coordinates. Add them by hand or the loader skips this row."
            )
            rows.append(row)
            continue

        near = (building["latitude"], building["longitude"])
        place = find_food_place(listing["name"], near, places)
        row["building"] = building["name"]
        row["latitude"], row["longitude"] = place["coordinates"] if place else near
        row["location_source_url"] = place["url"] if place else building["source_url"]
        row["opening_hours"] = place["opening_hours"] if place else ""

        if not row["opening_hours"]:
            row["notes"] = "No hours found. Check nudining.com and add them by hand."
        elif parse_opening_hours(row["opening_hours"]) is None:
            row["notes"] = "The loader can't read these hours. Rewrite them by hand."
        rows.append(row)
    return rows


def write_csv(path: Path, rows: list[dict], fields: list[str]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    k: str(v).lower() if isinstance(v, bool) else v
                    for k, v in row.items()
                }
            )


def main() -> None:
    pulled_at = date.today().isoformat()
    try:
        print("Asking OpenStreetMap for campus buildings...")
        elements = fetch_osm()
        print("Reading the Husky Card dining page...")
        html = fetch_husky_card_page()
    except (PullError, httpx.HTTPError) as exc:
        sys.exit(f"Pull failed, no files were changed: {exc}")

    buildings = buildings_from_osm(elements, pulled_at)
    dining = dining_rows(
        parse_dining_page(html), buildings, food_places_from_osm(elements), pulled_at
    )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    write_csv(OUT_DIR / "buildings.csv", buildings, BUILDING_FIELDS)
    write_csv(OUT_DIR / "dining_locations.csv", dining, DINING_FIELDS)

    print(
        f"Wrote {len(buildings)} buildings and {len(dining)} dining locations to {OUT_DIR}"
    )
    needs_review = [row for row in dining if row["notes"]]
    if needs_review:
        print(f"{len(needs_review)} dining rows have notes to review:")
        for row in needs_review:
            print(
                f"  {row['name']} ({row['building'] or 'no building'}): {row['notes']}"
            )


if __name__ == "__main__":
    main()
