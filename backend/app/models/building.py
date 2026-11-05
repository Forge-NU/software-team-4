from typing import TYPE_CHECKING

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.mixins import SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.accessibility_feature import AccessibilityFeature
    from app.models.building_entrance import BuildingEntrance
    from app.models.dining_location import DiningLocation
    from app.models.resource import Resource


class Building(SourceTrackingMixin, Base):
    __tablename__ = "buildings"

    building_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    abbreviation: Mapped[str | None] = mapped_column(String)
    address: Mapped[str | None] = mapped_column(String)
    description: Mapped[str | None] = mapped_column(Text)
    hours: Mapped[str | None] = mapped_column(String)
    number_of_floors: Mapped[int | None] = mapped_column(Integer)
    # Longitude/latitude point in WGS 84 (SRID 4326), the coordinate system GPS and map apps use.
    location: Mapped[WKBElement] = mapped_column(
        Geometry("POINT", srid=4326), nullable=False
    )

    # passive_deletes lets the database's ON DELETE rules handle child rows when a building is deleted.
    entrances: Mapped[list["BuildingEntrance"]] = relationship(
        back_populates="building", cascade="all, delete-orphan", passive_deletes=True
    )
    resources: Mapped[list["Resource"]] = relationship(
        back_populates="building", cascade="all, delete-orphan", passive_deletes=True
    )
    accessibility_features: Mapped[list["AccessibilityFeature"]] = relationship(
        back_populates="building", cascade="all, delete-orphan", passive_deletes=True
    )
    # Dining locations outlive their building (building_id is set to NULL), so no delete cascade.
    dining_locations: Mapped[list["DiningLocation"]] = relationship(
        back_populates="building", passive_deletes=True
    )
