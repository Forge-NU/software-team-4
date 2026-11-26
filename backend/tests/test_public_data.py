from sqlalchemy import func, select

from app.models import Building, DiningLocation, OpeningHours
from scripts.load_public_data import load_buildings, load_dining
from scripts.opening_hours import parse_opening_hours
from scripts.pull_public_data import (
    dining_rows,
    normalize,
    parse_dining_page,
    parse_listing,
)

HOUR = 3600

# A cut-down copy of the Husky Card dining page, same structure as the real one.
DINING_PAGE = """
<div>
  <h3>Residential Dining Centers</h3>
  <p><em>Accepts Meal Plans, Guest Meals, Dining Dollars, Husky Dollars, and Bonus Bucks</em></p>
  <h4><strong><span>Boston Campus</span></strong></h4>
  <ul>
    <li>Kigo Kitchen (Stetson West)</li>
    <li><span>Outtakes at Stetson West (10 points/meal)+</span></li>
  </ul>
  <h4><strong><span>Oakland Campus</span></strong></h4>
  <ul><li>Founders Commons*</li></ul>
</div>
<div>
  <h3><a href="https://nudining.com/public">Retail Dining Locations</a></h3>
  <p><em>Accepts Dining Dollars, Husky Dollars, and Bonus Bucks</em></p>
  <h4><strong><span>Boston Campus</span></strong></h4>
  <ul>
    <li><a href="https://www.starbucks.com/">Starbucks</a> (Curry Student Center, Churchill Hall)</li>
    <li>Equator Coffees at Snell Library</li>
  </ul>
  <h4><strong><span>New York City Campus</span></strong></h4>
  <ul><li>4th Floor Cafe (Carson Hall), Monday-Friday 8am-6pm*</li></ul>
</div>
"""


def test_hours_for_a_range_of_days():
    assert parse_opening_hours("Mo-We 07:00-22:00") == [
        (0, 7 * HOUR, 22 * HOUR),
        (1, 7 * HOUR, 22 * HOUR),
        (2, 7 * HOUR, 22 * HOUR),
    ]


def test_later_rules_replace_earlier_ones():
    rows = parse_opening_hours("Mo-Su 08:00-20:00; Su 10:00-16:00; Sa closed")
    assert (6, 10 * HOUR, 16 * HOUR) in rows
    assert not [row for row in rows if row[0] == 5]
    assert len(rows) == 6


def test_hours_past_midnight_and_split_days():
    assert parse_opening_hours("Fr 11:00-01:00") == [(4, 11 * HOUR, 25 * HOUR)]
    assert parse_opening_hours("Sa,Su 09:00-11:00,12:00-14:00") == [
        (5, 9 * HOUR, 11 * HOUR),
        (5, 12 * HOUR, 14 * HOUR),
        (6, 9 * HOUR, 11 * HOUR),
        (6, 12 * HOUR, 14 * HOUR),
    ]


def test_open_all_the_time():
    assert parse_opening_hours("24/7") == [(day, 0, 24 * HOUR) for day in range(7)]


def test_hours_the_loader_cant_read():
    assert parse_opening_hours("Mo-Fr 08:00-20:00; PH off") is None
    assert parse_opening_hours("Jan-Mar Mo 08:00-12:00") is None
    assert parse_opening_hours("sometimes") is None


def test_normalize():
    assert normalize("D’Angelo’s") == normalize("D'Angelos")
    assert normalize("Science & Engineering") == "science and engineering"


def test_parse_listing():
    assert parse_listing("Dunkin' (Hayden Hall, Shillman Hall)") == (
        "Dunkin'",
        ["Hayden Hall", "Shillman Hall"],
    )
    assert parse_listing("the Market at Curry Student Center") == (
        "The Market at Curry Student Center",
        ["Curry Student Center"],
    )
    assert parse_listing("The Market at 60 Belvidere Street ($14/meal swipe)") == (
        "The Market at 60 Belvidere Street",
        ["60 Belvidere Street"],
    )
    assert parse_listing("Subway") == ("Subway", [""])


def test_parse_dining_page():
    listings = parse_dining_page(DINING_PAGE)
    assert [(item["name"], item["building"]) for item in listings] == [
        ("Kigo Kitchen", "Stetson West"),
        ("Outtakes at Stetson West", "Stetson West"),
        ("Starbucks", "Curry Student Center"),
        ("Starbucks", "Churchill Hall"),
        ("Equator Coffees at Snell Library", "Snell Library"),
    ]
    kigo, outtakes = listings[0], listings[1]
    assert kigo["accepts_dining_dollars"] and kigo["accepts_husky_dollars"]
    # Marked "+", meal swipes only.
    assert not outtakes["accepts_dining_dollars"]
    assert not outtakes["accepts_husky_dollars"]


def osm_building(name, lat, lon):
    return {
        "name": name,
        "latitude": lat,
        "longitude": lon,
        "source_url": f"https://www.openstreetmap.org/way/{len(name)}",
        "pulled_at": "2026-11-26",
    }


def test_dining_rows_match_buildings_and_food_places():
    buildings = [
        osm_building("Curry Student Center", 42.3391, -71.0876),
        osm_building("Northeastern EXP", 42.3371, -71.0876),
    ]
    places = [
        {
            "name": "Starbucks",
            "coordinates": (42.3390, -71.0873),
            "opening_hours": "Mo-Fr 07:00-20:00",
            "url": "https://www.openstreetmap.org/node/1",
        },
        # Same name but across campus, so not the Saxbys at EXP.
        {
            "name": "Saxbys",
            "coordinates": (42.3420, -71.0950),
            "opening_hours": "24/7",
            "url": "https://www.openstreetmap.org/node/2",
        },
    ]
    listings = [
        {
            "name": n,
            "building": b,
            "accepts_dining_dollars": True,
            "accepts_husky_dollars": True,
        }
        for n, b in [
            ("Starbucks", "Curry Student Center"),
            ("Saxbys", "EXP"),
            ("Pizza", "60 Belvidere"),
        ]
    ]

    starbucks, saxbys, pizza = dining_rows(listings, buildings, places, "2026-11-26")

    assert (starbucks["latitude"], starbucks["longitude"]) == (42.3390, -71.0873)
    assert starbucks["opening_hours"] == "Mo-Fr 07:00-20:00"
    assert starbucks["notes"] == ""

    assert saxbys["building"] == "Northeastern EXP"
    assert (saxbys["latitude"], saxbys["longitude"]) == (42.3371, -71.0876)
    assert saxbys["opening_hours"] == ""
    assert "No hours" in saxbys["notes"]

    assert pizza["latitude"] == ""
    assert "not found" in pizza["notes"]


def building_row(name, source_url="https://www.openstreetmap.org/way/1"):
    return {
        "name": name,
        "latitude": "42.3378",
        "longitude": "-71.0869",
        "source_url": source_url,
        "pulled_at": "2026-11-26",
    }


def dining_row(name, building, opening_hours=""):
    return {
        "name": name,
        "building": building,
        "latitude": "42.3390",
        "longitude": "-71.0873",
        "accepts_dining_dollars": "true",
        "accepts_husky_dollars": "false",
        "opening_hours": opening_hours,
        "source_url": "https://huskycard.northeastern.edu/dining-halls",
        "pulled_at": "2026-11-26",
    }


def count(db, model):
    return db.scalar(select(func.count()).select_from(model))


def test_load_buildings_twice_makes_no_duplicates(db):
    before = count(db, Building)
    rows = [
        # The seed spells it "and", OpenStreetMap uses "&".
        building_row("Interdisciplinary Science & Engineering Complex"),
        building_row("Ryder Hall", "https://www.openstreetmap.org/way/2"),
    ]

    first = load_buildings(db, rows)
    second = load_buildings(db, rows)

    assert first == {"added": 1, "updated": 1, "kept": 0, "skipped": 0}
    assert second == {"added": 0, "updated": 2, "kept": 0, "skipped": 0}
    assert count(db, Building) == before + 1
    isec = db.scalar(
        select(Building).where(Building.name.startswith("Interdisciplinary"))
    )
    assert isec.name == "Interdisciplinary Science and Engineering Complex"
    assert isec.source == "https://www.openstreetmap.org/way/1"


def test_load_keeps_buildings_from_other_sources(db):
    snell = db.scalar(select(Building).where(Building.name == "Snell Library"))
    snell.source = "airtable"
    db.flush()

    counts = load_buildings(db, [building_row("Snell Library")])

    assert counts["kept"] == 1
    assert snell.source == "airtable"


def test_load_skips_rows_without_coordinates(db):
    row = building_row("Somewhere") | {"latitude": "", "longitude": ""}
    assert load_buildings(db, [row])["skipped"] == 1


def test_load_dining_twice_makes_no_duplicates_and_replaces_hours(db):
    before = count(db, DiningLocation)
    load_dining(
        db, [dining_row("Starbucks", "Curry Student Center", "Mo-Fr 07:00-20:00")]
    )
    counts = load_dining(
        db, [dining_row("Starbucks", "Curry Student Center", "Sa 10:00-14:00")]
    )

    assert counts["updated"] == 1
    assert count(db, DiningLocation) == before + 1
    starbucks = db.scalar(
        select(DiningLocation).where(DiningLocation.name == "Starbucks")
    )
    assert starbucks.building.name == "Curry Student Center"
    assert starbucks.accepts_dining_dollars is True
    assert starbucks.accepts_husky_dollars is False
    hours = db.scalars(
        select(OpeningHours).where(OpeningHours.dining_id == starbucks.dining_id)
    ).all()
    assert [(h.day_of_week, h.opens_at, h.closes_at) for h in hours] == [
        (5, 10 * HOUR, 14 * HOUR)
    ]


def test_blank_hours_keep_the_saved_hours(db):
    load_dining(db, [dining_row("Starbucks", "Curry Student Center", "Mo 07:00-20:00")])
    load_dining(db, [dining_row("Starbucks", "Curry Student Center", "")])

    starbucks = db.scalar(
        select(DiningLocation).where(DiningLocation.name == "Starbucks")
    )
    hours = db.scalars(
        select(OpeningHours).where(OpeningHours.dining_id == starbucks.dining_id)
    ).all()
    assert len(hours) == 1


def test_same_name_in_two_buildings_is_two_locations(db):
    load_dining(
        db,
        [
            dining_row("Starbucks", "Curry Student Center"),
            dining_row("Starbucks", "Snell Library"),
        ],
    )
    names = db.scalars(
        select(DiningLocation).where(DiningLocation.name == "Starbucks")
    ).all()
    assert len(names) == 2
