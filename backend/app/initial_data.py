"""Load the seed CSVs in backend/data/seed/ into the database.

Run from backend/ after `alembic upgrade head`:

    python -m app.initial_data

Every seeded table is emptied and reloaded in a single transaction, so the database always matches
the CSVs. If any row fails, nothing is changed. Refuses to run against a database that isn't on this
machine unless --force is passed.
"""

import argparse
import csv
import logging
import sys
from datetime import datetime
from pathlib import Path

from geoalchemy2 import WKTElement
from sqlalchemy import (
    Boolean,
    Connection,
    DateTime,
    Engine,
    Integer,
    Table,
    insert,
    text,
)
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError

from app.core.config import settings
from app.core.db import engine
from app.models import (
    Building,
    BuildingEntrance,
    Category,
    DiningLocation,
    Event,
    OpeningHours,
    Place,
    ResourceType,
)
from app.models.associations import (
    building_categories,
    entrance_buildings,
    place_categories,
)

logging.basicConfig(level=logging.INFO, format="%(message)s")
logger = logging.getLogger(__name__)

SEED_DIR = Path(__file__).resolve().parents[1] / "data" / "seed"
LOCAL_HOSTS = {None, "localhost", "127.0.0.1", "::1"}

# Parents before children, so every foreign key points at a row that already exists.
SEED_FILES: list[tuple[Table, str]] = [
    (Building.__table__, "buildings.csv"),
    (BuildingEntrance.__table__, "building_entrances.csv"),
    (entrance_buildings, "entrance_buildings.csv"),
    (DiningLocation.__table__, "dining_locations.csv"),
    (Place.__table__, "places.csv"),
    (Category.__table__, "categories.csv"),
    (place_categories, "place_categories.csv"),
    (building_categories, "building_categories.csv"),
    (ResourceType.__table__, "resource_types.csv"),
    (OpeningHours.__table__, "opening_hours.csv"),
    (Event.__table__, "events.csv"),
]

TRUE_VALUES = {"true", "t", "yes", "y", "1"}
FALSE_VALUES = {"false", "f", "no", "n", "0"}


class SeedError(Exception):
    pass


def parse_value(raw: str, column) -> object:
    """Convert a CSV string to the Python type of its column. Blank cells become NULL."""
    value = raw.strip()
    if value == "":
        return None
    if isinstance(column.type, Boolean):
        if value.lower() in TRUE_VALUES:
            return True
        if value.lower() in FALSE_VALUES:
            return False
        raise ValueError(f"{column.name}: expected true/false, got {value!r}")
    if isinstance(column.type, Integer):
        return int(value)
    if isinstance(column.type, DateTime):
        return datetime.fromisoformat(value)
    return value


def parse_location(lat_raw: str, lng_raw: str) -> WKTElement | None:
    """Turn latitude/longitude cells into a PostGIS point. WKT points are written longitude first."""
    lat_raw, lng_raw = lat_raw.strip(), lng_raw.strip()
    if not lat_raw and not lng_raw:
        return None
    if not lat_raw or not lng_raw:
        raise ValueError(
            "latitude and longitude must both be filled in or both be blank"
        )
    lat, lng = float(lat_raw), float(lng_raw)
    if not -90 <= lat <= 90 or not -180 <= lng <= 180:
        raise ValueError(f"coordinates out of range: latitude={lat}, longitude={lng}")
    return WKTElement(f"POINT({lng} {lat})", srid=4326)


def read_rows(table: Table, path: Path) -> list[tuple[int, dict]]:
    """Read a seed CSV into (line number, row) pairs ready to insert into `table`."""
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        headers = set(reader.fieldnames or [])
        has_location = "location" in table.c
        allowed = {c.name for c in table.c if c.name != "location"}
        if has_location:
            allowed |= {"latitude", "longitude"}
        unknown = headers - allowed
        if unknown:
            raise SeedError(f"{path.name}: unknown column(s) {sorted(unknown)}")

        rows = []
        for record in reader:
            line = reader.line_num
            try:
                row = {
                    name: parse_value(raw or "", table.c[name])
                    for name, raw in record.items()
                    if name not in ("latitude", "longitude")
                }
                if has_location:
                    row["location"] = parse_location(
                        record.get("latitude") or "", record.get("longitude") or ""
                    )
            except ValueError as exc:
                raise SeedError(f"{path.name} line {line}: {exc}") from exc
            rows.append((line, row))
        return rows


def reset_id_sequence(conn: Connection, table: Table) -> None:
    """Point the table's ID counter past the highest seeded ID, so the next insert doesn't collide."""
    if len(table.primary_key.columns) != 1:
        return  # Link tables have a two-column key and no ID counter.
    pk = next(iter(table.primary_key.columns)).name
    conn.execute(
        text(
            f"SELECT setval(pg_get_serial_sequence('{table.name}', '{pk}'), "
            f"COALESCE(MAX({pk}), 1), MAX({pk}) IS NOT NULL) FROM {table.name}"
        )
    )


def seed(bind: Engine = engine) -> dict[str, int]:
    counts = {}
    tables = [table for table, _ in SEED_FILES]
    with bind.begin() as conn:
        table_list = ", ".join(t.name for t in tables)
        conn.execute(text(f"TRUNCATE {table_list} RESTART IDENTITY CASCADE"))

        for table, (_, filename) in zip(tables, SEED_FILES, strict=True):
            path = SEED_DIR / filename
            if not path.exists():
                raise SeedError(f"missing seed file {path}")
            rows = read_rows(table, path)
            # One row at a time so a database error can name the CSV line that caused it.
            for line, row in rows:
                try:
                    conn.execute(insert(table), row)
                except DBAPIError as exc:
                    detail = str(exc.orig).strip().splitlines()[0]
                    raise SeedError(f"{filename} line {line}: {detail}") from exc
            reset_id_sequence(conn, table)
            counts[table.name] = len(rows)
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Replace all seeded tables with the data in backend/data/seed/."
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="allow running against a database that isn't on this machine",
    )
    args = parser.parse_args()

    url = make_url(settings.database_url)
    if url.host not in LOCAL_HOSTS and not args.force:
        sys.exit(
            f"Refusing to seed {url.host}: this deletes and reloads every seeded table. "
            "Only local databases are allowed. Pass --force if you really mean it."
        )

    logger.info("Seeding %s on %s from %s", url.database, url.host, SEED_DIR)
    try:
        counts = seed()
    except SeedError as exc:
        sys.exit(f"Seeding failed, no changes were made: {exc}")
    for table_name, count in counts.items():
        logger.info("  %-24s %d rows", table_name, count)
    logger.info("Done.")


if __name__ == "__main__":
    main()
