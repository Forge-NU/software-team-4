from pydantic import BaseModel


class Bathroom(BaseModel):
    """A restroom: a row in places linked to the Restrooms category (CAT_RESTROOM) or a child of it."""

    id: int  # places.place_id
    building_id: int | None
    name: str
    floor: int | None  # negative = basement, null = unknown
    room_number: str | None
    description: str | None
    availability_note: str | None
    is_accessible: bool | None  # null = nobody has checked yet
    # True when the place is linked to the Gender-neutral restrooms category.
    is_gender_neutral: bool
    # The restroom's own point, or its building's when it has none. Null when neither is known.
    latitude: float | None = None
    longitude: float | None = None
