# Import every model here so Base.metadata (and Alembic) knows about all tables.

from app.models import associations  # noqa: F401  (registers the link tables)
from app.models.building import Building
from app.models.building_entrance import BuildingEntrance
from app.models.campus_document import CampusDocument
from app.models.category import Category
from app.models.dining_location import DiningLocation
from app.models.event import Event
from app.models.opening_hours import OpeningHours
from app.models.place import Place
from app.models.resource_type import ResourceType

__all__ = [
    "Building",
    "BuildingEntrance",
    "CampusDocument",
    "Category",
    "DiningLocation",
    "Event",
    "OpeningHours",
    "Place",
    "ResourceType",
]
