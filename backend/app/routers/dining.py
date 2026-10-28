from fastapi import APIRouter, HTTPException

from app.data.dining import DINING_LOCATIONS, find_dining_location
from app.schemas.dining import DiningLocation

router = APIRouter(prefix="/dining", tags=["dining"])


@router.get("", response_model=list[DiningLocation])
def list_dining_locations(accepts_dining_dollars: bool | None = None):
    if accepts_dining_dollars is None:
        return DINING_LOCATIONS
    return [
        location
        for location in DINING_LOCATIONS
        if location.accepts_dining_dollars == accepts_dining_dollars
    ]


@router.get("/{dining_id}", response_model=DiningLocation)
def get_dining_location(dining_id: int):
    location = find_dining_location(dining_id)
    if location is None:
        raise HTTPException(status_code=404, detail="Dining location not found")
    return location
