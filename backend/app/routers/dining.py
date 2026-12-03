from fastapi import APIRouter, HTTPException
from sqlalchemy import false, func, select

from app import models
from app.core.db import DbSession
from app.models.opening_hours import opening_hours_column
from app.schemas.dining import DiningLocation

router = APIRouter(prefix="/dining", tags=["dining"])

dining = models.DiningLocation
# The database allows NULL (not checked yet) for the payment flags, but the API has always
# returned true/false, so an unchecked flag is reported as not accepted.
HUSKY_DOLLARS = func.coalesce(dining.accepts_husky_dollars, false())
DINING_DOLLARS = func.coalesce(dining.accepts_dining_dollars, false())

DINING_COLUMNS = (
    dining.dining_id,
    dining.name,
    dining.building_id,
    models.Building.name.label("building_name"),
    func.coalesce(dining.address, models.Building.address).label("address"),
    opening_hours_column(models.OpeningHours.dining_id, dining.dining_id),
    func.ST_Y(dining.location).label("latitude"),
    func.ST_X(dining.location).label("longitude"),
    HUSKY_DOLLARS.label("accepts_husky_dollars"),
    DINING_DOLLARS.label("accepts_dining_dollars"),
)


def dining_query():
    return select(*DINING_COLUMNS).select_from(dining).outerjoin(dining.building)


@router.get("", response_model=list[DiningLocation])
def list_dining_locations(db: DbSession, accepts_dining_dollars: bool | None = None):
    query = dining_query().order_by(dining.dining_id)
    if accepts_dining_dollars is not None:
        query = query.where(DINING_DOLLARS == accepts_dining_dollars)
    return [row._asdict() for row in db.execute(query)]


@router.get("/{dining_id}", response_model=DiningLocation)
def get_dining_location(dining_id: int, db: DbSession):
    row = db.execute(
        dining_query().where(dining.dining_id == dining_id)
    ).one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Dining location not found")
    return row._asdict()
