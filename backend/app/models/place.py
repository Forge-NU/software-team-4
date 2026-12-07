from typing import TYPE_CHECKING

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.associations import place_categories, place_resource_types
from app.models.mixins import AirtableRecordMixin, SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.building import Building
    from app.models.category import Category
    from app.models.opening_hours import OpeningHours
    from app.models.resource_type import ResourceType


class Place(AirtableRecordMixin, SourceTrackingMixin, Base):
    """A specific destination such as a classroom, restroom, printer, bench or bike rack.

    What kind of place it is comes from its categories. Indoor places belong to a building and
    usually use the building's location; outdoor places have no building and their own location.
    Dining has its own table (dining_locations).
    """

    __tablename__ = "places"

    place_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Indoor places are deleted along with their building.
    building_id: Mapped[int | None] = mapped_column(
        ForeignKey("buildings.building_id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    # Whole-number floor; negative for basement levels.
    floor: Mapped[int | None] = mapped_column(Integer)
    room_number: Mapped[str | None] = mapped_column(String)
    availability_note: Mapped[str | None] = mapped_column(Text)
    # Whether the place itself is accessible; it says nothing about the route there. NULL means
    # nobody has checked yet. Applies to every kind of place, so it is a column; type-specific
    # details such as gender-neutral restrooms are child categories instead.
    is_accessible: Mapped[bool | None] = mapped_column(Boolean)
    location: Mapped[WKBElement | None] = mapped_column(Geometry("POINT", srid=4326))

    building: Mapped["Building | None"] = relationship(back_populates="places")
    opening_hours: Mapped[list["OpeningHours"]] = relationship(
        back_populates="place", cascade="all, delete-orphan", passive_deletes=True
    )
    categories: Mapped[list["Category"]] = relationship(
        secondary=place_categories, back_populates="places"
    )
    resource_types: Mapped[list["ResourceType"]] = relationship(
        secondary=place_resource_types, back_populates="places"
    )
