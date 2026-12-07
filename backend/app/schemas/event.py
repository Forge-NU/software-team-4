from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

EventCategory = Literal["career", "clubs", "social", "sports"]


class Event(BaseModel):
    """Matches the CampusEvent type in the frontend EventsScreen."""

    model_config = ConfigDict(from_attributes=True)

    # The table calls it event_id, but the frontend expects id.
    id: int = Field(validation_alias="event_id")
    title: str
    description: str
    location_name: str
    building_id: int | None
    start_time: datetime
    end_time: datetime
    category: EventCategory
