from typing import TYPE_CHECKING

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.mixins import SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.building import Building


class BuildingEntrance(SourceTrackingMixin, Base):
    __tablename__ = "building_entrances"

    entrance_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Entrances are deleted along with their building.
    building_id: Mapped[int] = mapped_column(
        ForeignKey("buildings.building_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    location_description: Mapped[str | None] = mapped_column(Text)
    location: Mapped[WKBElement | None] = mapped_column(Geometry("POINT", srid=4326))
    is_accessible: Mapped[bool | None] = mapped_column(Boolean)
    hours: Mapped[str | None] = mapped_column(String)

    building: Mapped["Building"] = relationship(back_populates="entrances")
