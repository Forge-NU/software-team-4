from fastapi import APIRouter, HTTPException
from geoalchemy2.shape import to_shape
from sqlalchemy import Select, or_, select
from sqlalchemy.orm import selectinload

from app.core.db import DbSession
from app.models import Category, Place
from app.models.associations import place_categories
from app.schemas.bathroom import Bathroom

router = APIRouter(prefix="/bathrooms", tags=["bathrooms"])

# Categories are matched by their Airtable ID, since category_id differs between databases.
RESTROOM = "CAT_RESTROOM"
GENDER_NEUTRAL = "CAT_RESTROOM_GENDER_NEUTRAL"


def restrooms_query() -> Select[tuple[Place]]:
    """Places linked to the Restrooms category or one of its direct children."""
    restroom_id = select(Category.category_id).where(Category.external_id == RESTROOM)
    restroom_categories = select(Category.category_id).where(
        or_(Category.category_id.in_(restroom_id), Category.parent_id.in_(restroom_id))
    )
    restroom_places = select(place_categories.c.place_id).where(
        place_categories.c.category_id.in_(restroom_categories)
    )
    return (
        select(Place)
        .where(Place.place_id.in_(restroom_places))
        .options(selectinload(Place.categories), selectinload(Place.building))
    )


def to_bathroom(place: Place) -> Bathroom:
    # Most restrooms have no point of their own yet, so the map falls back to the building's.
    location = (
        place.location
        if place.location is not None
        else (place.building.location if place.building is not None else None)
    )
    point = to_shape(location) if location is not None else None
    return Bathroom(
        id=place.place_id,
        building_id=place.building_id,
        name=place.name,
        floor=place.floor,
        room_number=place.room_number,
        description=place.description,
        availability_note=place.availability_note,
        is_accessible=place.is_accessible,
        is_gender_neutral=any(
            c.external_id == GENDER_NEUTRAL for c in place.categories
        ),
        latitude=point.y if point is not None else None,
        longitude=point.x if point is not None else None,
    )


@router.get("", response_model=list[Bathroom])
def list_bathrooms(
    db: DbSession, building_id: int | None = None, floor: int | None = None
):
    query = restrooms_query().order_by(Place.place_id)
    if building_id is not None:
        query = query.where(Place.building_id == building_id)
    if floor is not None:
        query = query.where(Place.floor == floor)
    return [to_bathroom(place) for place in db.scalars(query)]


@router.get("/{bathroom_id}", response_model=Bathroom)
def get_bathroom(bathroom_id: int, db: DbSession):
    # Any place that isn't a restroom (a printer, a classroom) is also a 404.
    place = db.scalars(restrooms_query().where(Place.place_id == bathroom_id)).first()
    if place is None:
        raise HTTPException(status_code=404, detail="Bathroom not found")
    return to_bathroom(place)
