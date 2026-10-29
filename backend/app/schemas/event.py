from typing import Literal

from pydantic import BaseModel

EventCategory = Literal["career", "clubs", "social", "sports"]


class Event(BaseModel):
    """Matches the CampusEvent type in the frontend EventsScreen."""

    id: int
    title: str
    description: str
    location_name: str
    building_id: int
    start_time: str
    end_time: str
    category: EventCategory
