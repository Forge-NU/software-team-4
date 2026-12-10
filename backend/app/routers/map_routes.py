"""Opt-in walking route preview for the campus Map tab."""

import os
from collections.abc import Iterator
from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg.rows import dict_row

from app.campus_inventory import building_selection, campus_data
from app.core.config import settings
from app.campus_routing import (
    ENTRANCE_POINT_JOIN,
    PilotError,
    closest_entrance,
    require_profile,
    route,
    route_from_point,
    snap_start,
    tunnel_options,
)

router = APIRouter(prefix="/map/pilot-route", tags=["map routing pilot"])


def pilot_db() -> Iterator[psycopg.Connection]:
    dsn = os.environ.get("FORGE_ROUTING_DSN") or settings.forge_routing_dsn
    if not dsn:
        raise HTTPException(503, "Walking routes are unavailable.")
    try:
        with psycopg.connect(dsn, connect_timeout=3, row_factory=dict_row) as db:
            yield db
    except psycopg.Error as exc:
        raise HTTPException(503, "Walking routes are unavailable.") from exc


PilotDb = Annotated[psycopg.Connection, Depends(pilot_db)]
Longitude = Annotated[float, Query(ge=-180, le=180)]
Latitude = Annotated[float, Query(ge=-90, le=90)]


StepWeight = Annotated[float, Query(ge=1, le=1000, allow_inf_nan=False)]


def route_inventory(db, avoid_steps):
    try:
        require_profile(db, avoid_steps, 1)
    except PilotError as exc:
        raise HTTPException(422, str(exc)) from exc
    row = db.execute("SELECT campus_snapshot FROM forge_routing_pilot.build").fetchone()
    return (row and row["campus_snapshot"]) or campus_data()["inventory"]


def routable_entrances(db: psycopg.Connection, inventory, avoid_steps):
    inventory_doors = {
        entry["entrance_id"]: entry for entry in inventory["entrances"]
    }
    rows = db.execute(
        f"""SELECT entrance_id, building_ids, approach_type,
                  ST_AsGeoJSON(ST_Transform(point.geom, 4326), 9)::json AS location
           FROM forge_routing_pilot.entrances AS entrance
           {ENTRANCE_POINT_JOIN}
           WHERE (NOT %s OR entrance.avoid_ok)
           ORDER BY entrance_id""", (avoid_steps,)
    )
    return [
        {
            "id": row["entrance_id"],
            "name": inventory_doors.get(row["entrance_id"], {}).get(
                "name", row["entrance_id"]
            ),
            "approach_type": row["approach_type"]
            or inventory_doors.get(row["entrance_id"], {}).get("approach_type"),
            "building_ids": row["building_ids"],
            "coordinates": row["location"]["coordinates"],
        }
        for row in rows
    ]


@router.get("/entrances")
def list_entrances(db: PilotDb, avoid_steps: bool = False):
    db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    inventory = route_inventory(db, avoid_steps)
    return [{"id": door["id"], "name": door["name"]} for door in routable_entrances(db, inventory, avoid_steps)]


def saved_destinations(db: psycopg.Connection, doors_by_building: dict[str, set[str]]):
    """Destinations loaded with the walking graph, when that table exists."""
    table = db.execute(
        "SELECT to_regclass('forge_routing_pilot.destinations') AS name"
    ).fetchone()
    if not table["name"] or not doors_by_building:
        return None
    rows = db.execute(
        """SELECT id, building_id, name, kind, longitude, latitude
           FROM forge_routing_pilot.destinations
           WHERE building_id = ANY(%s)
           ORDER BY name, id""",
        (list(doors_by_building),),
    ).fetchall()
    if not rows:
        return None
    buildings = []
    places = []
    for row in rows:
        if row["kind"] == "place":
            places.append(
                {
                    "id": row["id"],
                    "name": row["name"],
                    "building_id": row["building_id"],
                    "kind": "place",
                }
            )
        else:
            buildings.append(
                {
                    "id": row["id"],
                    "name": row["name"],
                    "building_id": row["building_id"],
                    "center": [row["longitude"], row["latitude"]],
                    "kind": "building",
                }
            )
    return buildings, places


@router.get("/options")
def route_options(db: PilotDb, avoid_steps: bool = False):
    db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    data = campus_data()
    inventory = route_inventory(db, avoid_steps)
    entrances = routable_entrances(db, inventory, avoid_steps)
    doors_by_building: dict[str, set[str]] = {}
    for door in entrances:
        for building_id in door["building_ids"]:
            doors_by_building.setdefault(building_id, set()).add(door["id"])
    entrance_coordinates = {door["id"]: door["coordinates"] for door in entrances}
    approach_types = {
        door["id"]: door["approach_type"] for door in entrances if door["approach_type"]
    }

    building_maps = {
        building["building_id"]: building_selection(
            inventory,
            building,
            doors_by_building[building["building_id"]],
            entrance_coordinates,
            approach_types,
        )
        for building in inventory["buildings"]
        if building["building_id"] in doors_by_building
    }
    portals = [] if avoid_steps else tunnel_options(db)
    tunnel_buildings = {portal["building_id"] for portal in portals}
    listed = saved_destinations(db, doors_by_building)
    if listed is None:
        buildings = [
            {
                "id": building["building_id"],
                "name": building["name"],
                "building_id": building["building_id"],
                "center": [building["longitude"], building["latitude"]],
                "kind": "building",
            }
            for building in inventory["buildings"]
            if building["building_id"] in building_maps
            or building["building_id"] in tunnel_buildings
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
            or place["building_id"] in tunnel_buildings
        ]
    else:
        buildings, places = listed
    return {
        "entrances": entrances,
        "avoid_steps": avoid_steps,
        "accessibility": "unverified",
        "building_maps": building_maps,
        "catalog": [{**b, **data["explore"].get(b["building_id"], {}), "places": list({
                        p["name"].casefold(): p for p in data["places"] + data["directory_places"]
                        if p["building_id"] == b["building_id"]
                    }.values()) + data["explore"].get(b["building_id"], {}).get("places", [])}
                    for b in inventory["buildings"]],
        "destinations": sorted(buildings, key=lambda item: (item["name"], item["id"]))
        + sorted(places, key=lambda item: (item["name"], item["id"])),
        "start": snap_start(db, -71.0903, 42.3389, max_offset_m=float("inf"), avoid_steps=avoid_steps)["point"][
            "coordinates"
        ]
        if entrances
        else None,
        "tunnel_entrances": portals,
        "walking_paths": db.execute(
            """SELECT json_build_object(
                   'type', 'FeatureCollection',
                   'features', COALESCE(json_agg(json_build_object(
                       'type', 'Feature',
                       'geometry', ST_AsGeoJSON(ST_Transform(geom, 4326), 9)::json,
                       'properties', json_build_object('has_steps', has_steps,
                         'needs_review', needs_review, 'elevator', elevator)
                   ) ORDER BY id), '[]'::json)
               ) AS paths FROM forge_routing_pilot.edges
               JOIN forge_routing_pilot.walk_edges(%s, 1) USING(id)""", (avoid_steps,)
        ).fetchone()["paths"],
    }


@router.get("/snap")
def snap_walking_start(db: PilotDb, longitude: Longitude, latitude: Latitude, avoid_steps: bool = False):
    try:
        return snap_start(db, longitude, latitude, avoid_steps=avoid_steps)["point"]
    except PilotError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("/closest-entrance")
def closest_outdoor_entrance(
    db: PilotDb, longitude: Longitude, latitude: Latitude, building_id: str,
    avoid_steps: bool = False, step_weight: StepWeight = 1,
):
    try:
        return closest_entrance(db, longitude, latitude, building_id, avoid_steps=avoid_steps, step_weight=step_weight)
    except PilotError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("/from-point")
def walking_route_from_point(
    db: PilotDb,
    longitude: Longitude,
    latitude: Latitude,
    to_building_entrance_id: str | None = None,
    to_building_id: str | None = None,
    to_tunnel_entrance_id: str | None = None,
    indoor_only: bool = False,
    avoid_steps: bool = False,
    step_weight: StepWeight = 1,
):
    if indoor_only and not to_tunnel_entrance_id:
        raise HTTPException(422, "Choose a destination tunnel entrance.")
    if (
        sum(map(bool, (to_building_entrance_id, to_building_id, to_tunnel_entrance_id)))
        != 1
    ):
        raise HTTPException(422, "Choose one arrival entrance or building.")
    try:
        return route_from_point(
            db,
            longitude,
            latitude,
            to_id=to_building_entrance_id,
            building_id=to_building_id,
            tunnel_id=to_tunnel_entrance_id,
            avoid_steps=avoid_steps,
            step_weight=step_weight,
        )
    except PilotError as exc:
        status = 404 if exc.code == "unknown_entrance" else 422
        raise HTTPException(status, str(exc)) from exc


@router.get("")
def walking_route(
    from_building_entrance_id: str,
    to_building_entrance_id: str,
    db: PilotDb,
    accessible: bool = False,
    avoid_steps: bool = False,
    step_weight: StepWeight = 1,
):
    if accessible:
        raise HTTPException(422, "The pilot has no verified accessible profile.")
    try:
        return route(db, from_building_entrance_id, to_building_entrance_id, avoid_steps=avoid_steps, step_weight=step_weight)
    except PilotError as exc:
        status = 404 if exc.code == "unknown_entrance" else 422
        raise HTTPException(status, str(exc)) from exc
