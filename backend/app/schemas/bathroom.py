from pydantic import BaseModel


class Bathroom(BaseModel):
    """Matches the proposed bathrooms table in docs/adr/0001-bathrooms-own-table.md."""

    bathroom_id: int
    building_id: int
    name: str
    floor: int  # negative = basement
    room_number: str | None = None
    location_description: str | None = None
    is_accessible: bool
    is_gender_neutral: bool
