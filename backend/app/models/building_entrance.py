from typing import TYPE_CHECKING

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import CheckConstraint, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.associations import entrance_buildings
from app.models.mixins import AirtableRecordMixin, SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.building import Building

# Same choices as Airtable's Entrances.approach_type.
APPROACH_TYPES = ("unknown", "level", "ramp", "steps", "mixed")


class BuildingEntrance(AirtableRecordMixin, SourceTrackingMixin, Base):
    """One physical exterior doorway, linked to every building it serves."""

    __tablename__ = "building_entrances"
    __table_args__ = (
        CheckConstraint(
            f"approach_type IN {APPROACH_TYPES}",
            name="ck_building_entrances_approach_type",
        ),
    )

    entrance_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str | None] = mapped_column(String)
    # How you get to the door: level ground, a ramp, steps, or a mix. A reported value is not a
    # verified step-free route.
    approach_type: Mapped[str | None] = mapped_column(String)
    location: Mapped[WKBElement | None] = mapped_column(Geometry("POINT", srid=4326))

    # Deleting a building removes its links here; the doorway itself stays, since it may serve
    # other buildings.
    buildings: Mapped[list["Building"]] = relationship(
        secondary=entrance_buildings, back_populates="entrances"
    )
