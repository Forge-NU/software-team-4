# Placeholder data until the database exists. Coordinates are approximate and only meant for frontend development.

from app.schemas.dining import DiningLocation

DINING_LOCATIONS: list[DiningLocation] = [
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


def find_dining_location(dining_id: int) -> DiningLocation | None:
    for location in DINING_LOCATIONS:
        if location.dining_id == dining_id:
            return location
    return None
