from typing import Literal

from pydantic import BaseModel

ApproachType = Literal["unknown", "level", "ramp", "steps", "mixed"]


class OpeningWindow(BaseModel):
    day_of_week: int
    opens_at: int
    closes_at: int


class Building(BaseModel):
    """Matches the BUILDINGS table."""

    building_id: int
    name: str
    abbreviation: str | None = None
    address: str | None = None
    description: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    number_of_floors: int | None = None
    opening_hours: list[OpeningWindow] | None = None
    # External IDs of the building's categories, for example CAT_BUILDING_ACADEMIC.
    categories: list[str] = []


class BuildingEntrance(BaseModel):
    """Matches the BUILDING_ENTRANCES table, with building_ids from ENTRANCE_BUILDINGS."""

    entrance_id: int
    # Every building this doorway serves (a shared doorway lists more than one).
    building_ids: list[int]
    name: str | None = None
    approach_type: ApproachType | None = None
    latitude: float | None = None
    longitude: float | None = None
