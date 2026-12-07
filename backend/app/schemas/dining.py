from pydantic import BaseModel

from app.schemas.building import OpeningWindow


class DiningLocation(BaseModel):
    """Matches the DINING_LOCATIONS table."""

    dining_id: int
    name: str
    building_id: int | None = None
    building_name: str | None = None
    address: str | None = None
    opening_hours: list[OpeningWindow] | None = None
    latitude: float
    longitude: float
    accepts_husky_dollars: bool
    accepts_dining_dollars: bool
