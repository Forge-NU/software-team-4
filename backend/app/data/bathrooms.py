# Placeholder data until the database exists. Locations are approximate and only meant for frontend development.

from app.schemas.bathroom import Bathroom

BATHROOMS: list[Bathroom] = [
    Bathroom(
        bathroom_id=1,
        building_id=1,
        name="Snell Library Lower Level Restroom",
        floor=-1,
        room_number="B12",
        location_description="Down the hall from the Digital Media Commons",
        is_accessible=True,
        is_gender_neutral=False,
    ),
    Bathroom(
        bathroom_id=2,
        building_id=1,
        name="Snell Library First Floor Restroom",
        floor=1,
        room_number="104",
        location_description="Past the circulation desk on the left",
        is_accessible=True,
        is_gender_neutral=True,
    ),
    Bathroom(
        bathroom_id=3,
        building_id=1,
        name="Snell Library Second Floor Restroom",
        floor=2,
        room_number="214",
        location_description="Near the east stairwell",
        is_accessible=False,
        is_gender_neutral=False,
    ),
    Bathroom(
        bathroom_id=4,
        building_id=2,
        name="Curry Student Center First Floor Restroom",
        floor=1,
        room_number="120",
        location_description="Next to the dining area",
        is_accessible=True,
        is_gender_neutral=True,
    ),
    Bathroom(
        bathroom_id=5,
        building_id=2,
        name="Curry Student Center Second Floor Restroom",
        floor=2,
        room_number="230",
        location_description="Across from the student organization offices",
        is_accessible=True,
        is_gender_neutral=False,
    ),
    Bathroom(
        bathroom_id=6,
        building_id=3,
        name="Richards Hall First Floor Restroom",
        floor=1,
        room_number="105",
        location_description="Just inside the Quad entrance",
        is_accessible=False,
        is_gender_neutral=False,
    ),
    Bathroom(
        bathroom_id=7,
        building_id=4,
        name="ISEC Third Floor Restroom",
        floor=3,
        room_number="310",
        location_description="Near the main elevators",
        is_accessible=True,
        is_gender_neutral=True,
    ),
    Bathroom(
        bathroom_id=8,
        building_id=1,
        name="Snell Library First Floor Family Restroom",
        floor=1,
        room_number="108",
        location_description="Beside the first floor elevators",
        is_accessible=True,
        is_gender_neutral=True,
    ),
]


def find_bathroom(bathroom_id: int) -> Bathroom | None:
    for bathroom in BATHROOMS:
        if bathroom.bathroom_id == bathroom_id:
            return bathroom
    return None
