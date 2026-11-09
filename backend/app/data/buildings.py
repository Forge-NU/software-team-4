# Placeholder data until the database exists. Coordinates are approximate and only meant for frontend development.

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
        number_of_floors=6,
    ),
]

BUILDING_ENTRANCES: list[BuildingEntrance] = [
    BuildingEntrance(
        entrance_id=1,
        building_ids=[1],
        name="Main entrance facing Centennial Common",
        latitude=42.3386,
        longitude=-71.0882,
    ),
    BuildingEntrance(
        entrance_id=2,
        building_ids=[1],
        name="Side entrance near the Snell Engineering Center",
        latitude=42.3382,
        longitude=-71.0877,
    ),
    BuildingEntrance(
        entrance_id=3,
        building_ids=[2],
        name="Huntington Ave entrance",
        latitude=42.3394,
        longitude=-71.0873,
    ),
    BuildingEntrance(
        entrance_id=4,
        building_ids=[3],
        name="Entrance from the Quad",
        latitude=42.3398,
        longitude=-71.0884,
    ),
    BuildingEntrance(
        entrance_id=5,
        building_ids=[4],
        name="Columbus Ave entrance near the pedestrian bridge",
        latitude=42.3375,
        longitude=-71.0868,
    ),
]


def find_building(building_id: int) -> Building | None:
    for building in BUILDINGS:
        if building.building_id == building_id:
            return building
    return None
