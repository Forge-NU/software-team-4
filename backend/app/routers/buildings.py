from fastapi import APIRouter, HTTPException
from sqlalchemy import exists, func, select
from sqlalchemy.dialects.postgresql import aggregate_order_by

from app import models
from app.core.db import DbSession
from app.models.associations import entrance_buildings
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
)


def ensure_building_exists(db: DbSession, building_id: int) -> None:
    if not db.scalar(select(exists().where(models.Building.building_id == building_id))):
        raise HTTPException(status_code=404, detail="Building not found")


@router.get("", response_model=list[Building])
def list_buildings(db: DbSession):
    rows = db.execute(select(*BUILDING_COLUMNS).order_by(models.Building.building_id))
    return [row._asdict() for row in rows]


@router.get("/{building_id}", response_model=Building)
def get_building(building_id: int, db: DbSession):
    row = db.execute(
        select(*BUILDING_COLUMNS).where(models.Building.building_id == building_id)
    ).one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Building not found")
    return row._asdict()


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
