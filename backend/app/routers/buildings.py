from fastapi import APIRouter, HTTPException
from sqlalchemy import exists, func, select
from sqlalchemy.dialects.postgresql import aggregate_order_by

from app import models
from app.core.db import DbSession
from app.models.associations import building_categories, entrance_buildings
from app.models.opening_hours import opening_hours_column
from app.schemas.building import Building, BuildingEntrance

router = APIRouter(prefix="/buildings", tags=["buildings"])

# Locations are stored as PostGIS points; the API returns them as latitude/longitude.
BUILDING_COLUMNS = (
    models.Building.building_id,
    models.Building.name,
    models.Building.abbreviation,
    models.Building.address,
    models.Building.description,
    func.ST_Y(models.Building.location).label("latitude"),
    func.ST_X(models.Building.location).label("longitude"),
    models.Building.number_of_floors,
    opening_hours_column(models.OpeningHours.building_id, models.Building.building_id),
)


def with_categories(db: DbSession, rows) -> list[dict]:
    """Adds each building's category external IDs (stable across databases, unlike category_id)."""
    buildings = [row._asdict() for row in rows]
    ids = [building["building_id"] for building in buildings]
    links = db.execute(
        select(building_categories.c.building_id, models.Category.external_id)
        .join(
            models.Category,
            models.Category.category_id == building_categories.c.category_id,
        )
        .where(
            building_categories.c.building_id.in_(ids),
            models.Category.external_id.is_not(None),
        )
        .order_by(models.Category.external_id)
    )
    categories: dict[int, list[str]] = {}
    for building_id, external_id in links:
        categories.setdefault(building_id, []).append(external_id)
    for building in buildings:
        building["categories"] = categories.get(building["building_id"], [])
    return buildings


def ensure_building_exists(db: DbSession, building_id: int) -> None:
    if not db.scalar(select(exists().where(models.Building.building_id == building_id))):
        raise HTTPException(status_code=404, detail="Building not found")


@router.get("", response_model=list[Building])
def list_buildings(db: DbSession):
    rows = db.execute(select(*BUILDING_COLUMNS).order_by(models.Building.building_id))
    return with_categories(db, rows)


@router.get("/{building_id}", response_model=Building)
def get_building(building_id: int, db: DbSession):
    row = db.execute(
        select(*BUILDING_COLUMNS).where(models.Building.building_id == building_id)
    ).one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Building not found")
    return with_categories(db, [row])[0]


@router.get("/{building_id}/entrances", response_model=list[BuildingEntrance])
def list_building_entrances(building_id: int, db: DbSession):
    ensure_building_exists(db, building_id)
    entrance = models.BuildingEntrance
    link = entrance_buildings
    serves_building = select(link.c.entrance_id).where(link.c.building_id == building_id)
    rows = db.execute(
        select(
            entrance.entrance_id,
            # Every building the doorway serves, not just the one asked about.
            func.array_agg(aggregate_order_by(link.c.building_id, link.c.building_id)).label(
                "building_ids"
            ),
            entrance.name,
            entrance.approach_type,
            func.ST_Y(entrance.location).label("latitude"),
            func.ST_X(entrance.location).label("longitude"),
        )
        .join(link, link.c.entrance_id == entrance.entrance_id)
        .where(entrance.entrance_id.in_(serves_building))
        .group_by(entrance.entrance_id)
        .order_by(entrance.entrance_id)
    )
    return [row._asdict() for row in rows]
