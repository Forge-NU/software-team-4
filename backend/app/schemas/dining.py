from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter()

# pydantic schema with required fields for dining location
class DiningLocation(BaseModel):
    dining_id: int
    name: str
    latitude: float
    longitude: float
    accepts_husky_dollars: bool
    accepts_dining_dollars: bool

# mock data for dining locations
DINING_LOCATIONS = [
    DiningLocation(
        dining_id=1,
        name="Curry",
        latitude=42.3395,
        longitude=-71.0888,
        accepts_husky_dollars=True,
        accepts_dining_dollars=True,
    ),
    DiningLocation(
        dining_id=2,
        name="Snell Library Equator Coffees",
        latitude=42.3386,
        longitude=-71.0901,
        accepts_husky_dollars=True,
        accepts_dining_dollars=False,
    ),
    DiningLocation(
        dining_id=3,
        name="IV Campus Roots",
        latitude=42.3377,
        longitude=-71.0914,
        accepts_husky_dollars=True,
        accepts_dining_dollars=True,
    ),
]


@router.get("/dining", response_model=list[DiningLocation])
def get_dining_locations(
    accepts_dining_dollars: bool | None = None,
) -> list[DiningLocation]:
    if accepts_dining_dollars is None:
        return DINING_LOCATIONS

    return [
        location
        for location in DINING_LOCATIONS
        if location.accepts_dining_dollars == accepts_dining_dollars
    ]


@router.get("/dining/{dining_id}", response_model=DiningLocation)
def get_dining_location(dining_id: int) -> DiningLocation:
    for location in DINING_LOCATIONS:
        if location.dining_id == dining_id:
            return location

    raise HTTPException(status_code=404, detail="Dining location not found")
