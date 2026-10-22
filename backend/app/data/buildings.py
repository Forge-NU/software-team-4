# Placeholder data until the database exists. Coordinates and hours are approximate and only meant for frontend development.

from app.schemas.building import Building, BuildingEntrance

BUILDINGS: list[Building] = [
    Building(
        building_id=1,
        name="Snell Library",
        abbreviation="SL",
        address="360 Huntington Ave, Boston, MA 02115",
        description="Main campus library with study spaces, printers, and the Digital Media Commons.",
        latitude=42.3384,
        longitude=-71.0880,
        hours="Open 24 hours",
        number_of_floors=4,
    ),
    Building(
        building_id=2,
        name="Curry Student Center",
        abbreviation="CSC",
        address="346 Huntington Ave, Boston, MA 02115",
        description="Student center with dining, the bookstore, and student organization offices.",
        latitude=42.3391,
        longitude=-71.0875,
        hours="7:00 AM - 12:00 AM",
        number_of_floors=3,
    ),
    Building(
        building_id=3,
        name="Richards Hall",
        abbreviation="RI",
        address="360 Huntington Ave, Boston, MA 02115",
        description="Academic building with classrooms and faculty offices.",
        latitude=42.3400,
        longitude=-71.0886,
        hours="7:00 AM - 10:00 PM",
        number_of_floors=4,
    ),
    Building(
        building_id=4,
        name="Interdisciplinary Science and Engineering Complex",
        abbreviation="ISEC",
        address="805 Columbus Ave, Boston, MA 02120",
        description="Research building for science and engineering.",
        latitude=42.3377,
        longitude=-71.0870,
        hours="7:00 AM - 11:00 PM",
        number_of_floors=6,
    ),
]

BUILDING_ENTRANCES: list[BuildingEntrance] = [
    BuildingEntrance(
        entrance_id=1,
        building_id=1,
        location_description="Main entrance facing Centennial Common",
        latitude=42.3386,
        longitude=-71.0882,
        is_accessible=True,
        hours="Open 24 hours",
    ),
    BuildingEntrance(
        entrance_id=2,
        building_id=1,
        location_description="Side entrance near the Snell Engineering Center",
        latitude=42.3382,
        longitude=-71.0877,
        is_accessible=False,
        hours="7:00 AM - 10:00 PM",
    ),
    BuildingEntrance(
        entrance_id=3,
        building_id=2,
        location_description="Huntington Ave entrance",
        latitude=42.3394,
        longitude=-71.0873,
        is_accessible=True,
        hours="7:00 AM - 12:00 AM",
    ),
    BuildingEntrance(
        entrance_id=4,
        building_id=3,
        location_description="Entrance from the Quad",
        latitude=42.3398,
        longitude=-71.0884,
        is_accessible=True,
        hours="7:00 AM - 10:00 PM",
    ),
    BuildingEntrance(
        entrance_id=5,
        building_id=4,
        location_description="Columbus Ave entrance near the pedestrian bridge",
        latitude=42.3375,
        longitude=-71.0868,
        is_accessible=True,
        hours="7:00 AM - 11:00 PM",
    ),
]


def find_building(building_id: int) -> Building | None:
    for building in BUILDINGS:
        if building.building_id == building_id:
            return building
    return None
