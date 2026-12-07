from typing import TYPE_CHECKING

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import Boolean, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.associations import building_categories, building_resource_types
from app.models.mixins import AirtableRecordMixin, SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.building_entrance import BuildingEntrance
    from app.models.category import Category
    from app.models.dining_location import DiningLocation
    from app.models.opening_hours import OpeningHours
    from app.models.place import Place
    from app.models.resource_type import ResourceType


class Building(AirtableRecordMixin, SourceTrackingMixin, Base):
    __tablename__ = "buildings"

    building_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    abbreviation: Mapped[str | None] = mapped_column(String)
    address: Mapped[str | None] = mapped_column(String)
    description: Mapped[str | None] = mapped_column(Text)
    number_of_floors: Mapped[int | None] = mapped_column(Integer)
    # NULL means nobody has checked yet (Airtable's "unknown").
    has_bathrooms: Mapped[bool | None] = mapped_column(Boolean)
    bathroom_locations_note: Mapped[str | None] = mapped_column(Text)
    # Longitude/latitude point in WGS 84 (SRID 4326), the coordinate system GPS and map apps use.
    location: Mapped[WKBElement] = mapped_column(
        Geometry("POINT", srid=4326), nullable=False
    )

    # A doorway can serve more than one building, so entrances are linked through entrance_buildings.
    entrances: Mapped[list["BuildingEntrance"]] = relationship(
        secondary="entrance_buildings", back_populates="buildings"
    )
    # passive_deletes lets the database's ON DELETE rules handle child rows when a building is deleted.
    places: Mapped[list["Place"]] = relationship(
        back_populates="building", cascade="all, delete-orphan", passive_deletes=True
    )
    # Dining locations outlive their building (building_id is set to NULL), so no delete cascade.
    dining_locations: Mapped[list["DiningLocation"]] = relationship(
        back_populates="building", passive_deletes=True
    )
    opening_hours: Mapped[list["OpeningHours"]] = relationship(
        back_populates="building", cascade="all, delete-orphan", passive_deletes=True
    )
    categories: Mapped[list["Category"]] = relationship(
        secondary=building_categories, back_populates="buildings"
    )
    resource_types: Mapped[list["ResourceType"]] = relationship(
        secondary=building_resource_types, back_populates="buildings"
    )
