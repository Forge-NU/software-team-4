"""Load the reviewed CSVs from data/scraped/ into the database.

Run from backend/ after `alembic upgrade head` and after reviewing the files that
scripts.pull_public_data wrote:

    python -m scripts.load_public_data

Safe to run again. Buildings are matched by name, and dining locations by name and building, so
existing rows are updated instead of copied. A row is only overwritten if it's a placeholder or
came from the same source, so data someone entered by hand or imported from Airtable is kept.
Fields the scraper doesn't collect, like descriptions, are left alone. Rows without coordinates
are skipped.

Running `python -m app.initial_data` resets these tables to the seed CSVs, so load again after it.
"""

import csv
from datetime import UTC, datetime
from pathlib import Path

from geoalchemy2 import WKTElement
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.db import SessionLocal
from app.models import Building, DiningLocation, OpeningHours
from scripts.opening_hours import parse_opening_hours
from scripts.pull_public_data import OUT_DIR, normalize


def read_csv(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))

def point(row: dict) -> WKTElement:
    # WKT points are written longitude first.
    return WKTElement(f"POINT({row['longitude']} {row['latitude']})", srid=4326)

def pulled_at(row: dict) -> datetime:
    return datetime.fromisoformat(row["pulled_at"]).replace(tzinfo=UTC)

def can_replace(existing_source: str, new_source: str) -> bool:
    return existing_source in ("placeholder", new_source)


def load_buildings(db: Session, rows: list[dict]) -> dict[str, int]:
    counts = {"added": 0, "updated": 0, "kept": 0, "skipped": 0}
    existing = {normalize(b.name): b for b in db.scalars(select(Building))}

    for row in rows:
        if not row["latitude"] or not row["longitude"]:
            counts["skipped"] += 1
            continue
        building = existing.get(normalize(row["name"]))
        if building is None:
            building = Building(name=row["name"])
            db.add(building)
            existing[normalize(row["name"])] = building
            counts["added"] += 1
        elif can_replace(building.source, row["source_url"]):
            counts["updated"] += 1
        else:
            counts["kept"] += 1
            continue
        building.location = point(row)
        building.source = row["source_url"]
        building.last_verified_at = pulled_at(row)

    db.flush()
    return counts

def load_dining(db: Session, rows: list[dict]) -> dict[str, int]:
    counts = {"added": 0, "updated": 0, "kept": 0, "skipped": 0, "hours": 0}
    buildings = {normalize(b.name): b for b in db.scalars(select(Building))}
    existing = {
        (normalize(d.name), d.building_id): d
        for d in db.scalars(select(DiningLocation))
    }

    for row in rows:
        if not row["latitude"] or not row["longitude"]:
            counts["skipped"] += 1
            continue
        building = buildings.get(normalize(row["building"]))
        building_id = building.building_id if building else None
        key = (normalize(row["name"]), building_id)

        dining = existing.get(key)
        if dining is None:
            dining = DiningLocation(name=row["name"], building_id=building_id)
            db.add(dining)
            existing[key] = dining
            counts["added"] += 1
        elif can_replace(dining.source, row["source_url"]):
            counts["updated"] += 1
        else:
            counts["kept"] += 1
            continue
        dining.location = point(row)
        dining.accepts_dining_dollars = row["accepts_dining_dollars"] == "true"
        dining.accepts_husky_dollars = row["accepts_husky_dollars"] == "true"
        dining.source = row["source_url"]
        dining.last_verified_at = pulled_at(row)
        db.flush()

        # Blank or unreadable hours leave whatever hours are already saved.
        hours = (
            parse_opening_hours(row["opening_hours"]) if row["opening_hours"] else None
        )
        if hours is not None:
            db.execute(
                delete(OpeningHours).where(OpeningHours.dining_id == dining.dining_id)
            )
            db.add_all(
                OpeningHours(
                    dining_id=dining.dining_id,
                    day_of_week=day,
                    opens_at=opens_at,
                    closes_at=closes_at,
                )
                for day, opens_at, closes_at in hours
            )
            counts["hours"] += 1

    db.flush()
    return counts

def main() -> None:
    buildings = read_csv(OUT_DIR / "buildings.csv")
    dining = read_csv(OUT_DIR / "dining_locations.csv")
    with SessionLocal() as db:
        building_counts = load_buildings(db, buildings)
        dining_counts = load_dining(db, dining)
        db.commit()
    print(f"Buildings: {building_counts}")
    print(f"Dining locations: {dining_counts}")


if __name__ == "__main__":
    main()
