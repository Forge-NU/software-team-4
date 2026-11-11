"""Opt-in walking route preview for the campus Map tab."""

import os
from collections.abc import Iterator
from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from psycopg.rows import dict_row
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.campus_inventory import building_selection, campus_data, campus_overview
from app.campus_routing import PilotError, route
from app.core.config import ENV_FILE

router = APIRouter(prefix="/map/pilot-route", tags=["map routing pilot"])
campus_router = APIRouter(prefix="/map", tags=["campus map"])


class RoutingSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    forge_routing_dsn: str = ""


def routing_dsn() -> str:
    return os.environ.get("FORGE_ROUTING_DSN") or RoutingSettings().forge_routing_dsn


@campus_router.get("/campus")
def campus_map():
    return campus_overview()


def pilot_db() -> Iterator[psycopg.Connection]:
    dsn = routing_dsn()
    if not dsn:
        raise HTTPException(503, "Walking routes are unavailable.")
    try:
        with psycopg.connect(dsn, connect_timeout=3, row_factory=dict_row) as db:
            yield db
    except psycopg.Error as exc:
        raise HTTPException(503, "Walking routes are unavailable.") from exc


PilotDb = Annotated[psycopg.Connection, Depends(pilot_db)]


def routable_entrances(db: psycopg.Connection):
    names = {
        entry["entrance_id"]: entry["name"]
        for entry in campus_data()["inventory"]["entrances"]
    }
    rows = db.execute(
        """SELECT entrance_id, building_ids FROM forge_routing_pilot.entrances
           WHERE vertex_id IS NOT NULL ORDER BY entrance_id"""
    )
    return [
        {
            "id": row["entrance_id"],
            "name": names.get(row["entrance_id"], row["entrance_id"]),
            "building_ids": row["building_ids"],
        }
        for row in rows
    ]


@router.get("/entrances")
def list_entrances(db: PilotDb):
    return [{"id": door["id"], "name": door["name"]} for door in routable_entrances(db)]


@router.get("/options")
def route_options(db: PilotDb):
    data = campus_data()
    entrances = routable_entrances(db)
    inventory = data["inventory"]
    doors_by_building: dict[str, set[str]] = {}
    for door in entrances:
        for building_id in door["building_ids"]:
            doors_by_building.setdefault(building_id, set()).add(door["id"])

    building_maps = {
        building["building_id"]: building_selection(
            inventory, building, doors_by_building[building["building_id"]]
        )
        for building in inventory["buildings"]
        if building["building_id"] in doors_by_building
    }
    buildings = [
        {
            "id": building_id,
            "name": selection["building"]["name"],
            "building_id": building_id,
            "kind": "building",
        }
        for building_id, selection in building_maps.items()
    ]
    places = [
        {
            "id": place["place_id"],
            "name": place["name"],
            "building_id": place["building_id"],
            "kind": "place",
        }
        for place in data["places"]
        if place["building_id"] in building_maps
    ]
    return {
        "entrances": entrances,
        "building_maps": building_maps,
        "destinations": sorted(buildings, key=lambda item: (item["name"], item["id"]))
        + sorted(places, key=lambda item: (item["name"], item["id"])),
    }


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
