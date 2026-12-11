"""Import Airtable-derived campus buildings, doors and their associations."""

import argparse
import json
import os
from pathlib import Path

import psycopg


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ready", type=Path)
    parser.add_argument(
        "--apply", action="store_true", help="Commit to the configured database"
    )
    args = parser.parse_args()
    buildings = json.loads((args.ready / "Buildings.json").read_bytes())
    entrances = [
        f["properties"]
        for f in json.loads((args.ready / "entrances.geojson").read_bytes())["features"]
    ]
    ids = {b["building_id"] for b in buildings}
    if len(ids) != len(buildings) or len({e["entrance_id"] for e in entrances}) != len(
        entrances
    ):
        raise ValueError("Duplicate Airtable stable identifier")
    if any(set(e["buildings"]) - ids for e in entrances):
        raise ValueError("Door refers to a missing building")
    with psycopg.connect(
        os.environ["FORGE_SHARED_POSTGRES_DSN"], connect_timeout=5
    ) as db:
        db.execute("SET LOCAL lock_timeout = '5s'")
        db.execute("SELECT pg_advisory_xact_lock(19026987)")
        keys = {}
        for b in buildings:
            identifier = b["building_id"]
            existing = db.execute(
                """SELECT building_id, external_id FROM public.buildings
                   WHERE external_id = %s OR lower(name) = lower(%s) FOR UPDATE""",
                (identifier, b["name"]),
            ).fetchall()
            if len(existing) > 1 or (
                existing and existing[0][1] not in (None, identifier)
            ):
                raise ValueError(f"Ambiguous shared building match for {identifier}")
            if existing and existing[0][1] is None:
                db.execute(
                    "UPDATE public.buildings SET external_id = %s WHERE building_id = %s",
                    (identifier, existing[0][0]),
                )
            keys[identifier] = db.execute(
                """INSERT INTO public.buildings
                   (external_id, name, address, location, has_bathrooms, record_state, source)
                   VALUES (%s,%s,%s,ST_SetSRID(ST_MakePoint(%s,%s),4326),%s,%s,'Airtable')
                   ON CONFLICT (external_id) DO UPDATE SET
                     address = coalesce(EXCLUDED.address, buildings.address),
                     has_bathrooms = coalesce(EXCLUDED.has_bathrooms, buildings.has_bathrooms),
                     record_state = EXCLUDED.record_state
                   RETURNING building_id""",
                (
                    identifier,
                    b["name"],
                    b.get("address") or None,
                    b["longitude"],
                    b["latitude"],
                    {"yes": True, "no": False}.get(b.get("has_bathrooms")),
                    b.get("record_state"),
                ),
            ).fetchone()[0]
        for e in entrances:
            door = db.execute(
                """INSERT INTO public.building_entrances
                   (external_id, name, approach_type, location, record_state, source)
                   VALUES (%s,%s,%s,ST_SetSRID(ST_MakePoint(%s,%s),4326),%s,'Airtable')
                   ON CONFLICT (external_id) DO UPDATE SET
                     name = EXCLUDED.name, approach_type = EXCLUDED.approach_type,
                     location = EXCLUDED.location, record_state = EXCLUDED.record_state
                   RETURNING entrance_id""",
                (
                    e["entrance_id"],
                    e["name"],
                    e["approach_type"],
                    e["longitude"],
                    e["latitude"],
                    e.get("record_state"),
                ),
            ).fetchone()[0]
            with db.cursor() as cursor:
                cursor.executemany(
                    """INSERT INTO public.entrance_buildings (entrance_id, building_id)
                       VALUES (%s, %s) ON CONFLICT DO NOTHING""",
                    [(door, keys[b]) for b in e["buildings"]],
                )
        if not args.apply:
            db.rollback()
        print(
            {
                "committed": args.apply,
                "buildings": len(keys),
                "doors": len(entrances),
                "links": sum(len(e["buildings"]) for e in entrances),
            }
        )


if __name__ == "__main__":
    main()
