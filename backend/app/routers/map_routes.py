"""Opt-in walking route preview for the campus Map tab."""

import os
from collections.abc import Iterator
from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from psycopg.rows import dict_row

from app.campus_inventory import campus_data
from app.campus_routing import PilotError, route

router = APIRouter(prefix="/map/pilot-route", tags=["map routing pilot"])


def pilot_db() -> Iterator[psycopg.Connection]:
    dsn = os.environ.get("FORGE_ROUTING_DSN")
    if not dsn:
        raise HTTPException(503, "Walking routes are unavailable.")
    try:
        with psycopg.connect(dsn, connect_timeout=3, row_factory=dict_row) as db:
            yield db
    except psycopg.Error as exc:
        raise HTTPException(503, "Walking routes are unavailable.") from exc


PilotDb = Annotated[psycopg.Connection, Depends(pilot_db)]


@router.get("/entrances")
def list_entrances(db: PilotDb):
    names = {
        entry["entrance_id"]: entry["name"]
        for entry in campus_data()["inventory"]["entrances"]
    }
    rows = db.execute(
        """SELECT entrance_id FROM forge_routing_pilot.entrances
           WHERE vertex_id IS NOT NULL ORDER BY entrance_id"""
    )
    return [
        {
            "id": row["entrance_id"],
            "name": names.get(row["entrance_id"], row["entrance_id"]),
        }
        for row in rows
    ]


@router.get("")
def walking_route(
    from_building_entrance_id: str,
    to_building_entrance_id: str,
    db: PilotDb,
    accessible: bool = False,
):
    if accessible:
        raise HTTPException(422, "The pilot has no verified accessible profile.")
    try:
        return route(db, from_building_entrance_id, to_building_entrance_id)
    except PilotError as exc:
        status = 404 if exc.code == "unknown_entrance" else 422
        raise HTTPException(status, str(exc)) from exc
