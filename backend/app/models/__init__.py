# Import every model here so Base.metadata (and Alembic) knows about all tables.

from app.models.accessibility_feature import AccessibilityFeature
from app.models.building import Building
from app.models.building_entrance import BuildingEntrance
from app.models.dining_location import DiningLocation
from app.models.event import Event
from app.models.resource import Resource

__all__ = [
    "AccessibilityFeature",
    "Building",
    "BuildingEntrance",
    "DiningLocation",
    "Event",
    "Resource",
]
