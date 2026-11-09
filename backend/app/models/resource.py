from typing import TYPE_CHECKING

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.mixins import SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.building import Building


class Resource(SourceTrackingMixin, Base):
    """A building resource such as a bathroom, printer, or water fountain."""

    __tablename__ = "resources"

    resource_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Resources are deleted along with their building.
    building_id: Mapped[int] = mapped_column(
        ForeignKey("buildings.building_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    resource_type: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    floor: Mapped[int | None] = mapped_column(Integer)
    room_number: Mapped[str | None] = mapped_column(String)
    location_description: Mapped[str | None] = mapped_column(Text)
    location: Mapped[WKBElement | None] = mapped_column(Geometry("POINT", srid=4326))
    is_accessible: Mapped[bool | None] = mapped_column(Boolean)

    building: Mapped["Building"] = relationship(back_populates="resources")
