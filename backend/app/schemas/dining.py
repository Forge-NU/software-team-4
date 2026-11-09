from pydantic import BaseModel


class DiningLocation(BaseModel):
    """Matches the DINING_LOCATIONS table."""

    dining_id: int
    name: str
    latitude: float
    longitude: float
    accepts_husky_dollars: bool
    accepts_dining_dollars: bool
