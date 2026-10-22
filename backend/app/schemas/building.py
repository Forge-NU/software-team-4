from pydantic import BaseModel


class Building(BaseModel):
    """Matches the BUILDINGS table."""

    building_id: int
    name: str
    abbreviation: str | None = None
    address: str | None = None
    description: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    hours: str | None = None
    number_of_floors: int | None = None


class BuildingEntrance(BaseModel):
    """Matches the BUILDING_ENTRANCES table."""

    entrance_id: int
    building_id: int
    location_description: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    is_accessible: bool | None = None
    hours: str | None = None
