from typing import TYPE_CHECKING

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.associations import dining_categories
from app.models.mixins import AirtableRecordMixin, SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.building import Building
    from app.models.category import Category
    from app.models.opening_hours import OpeningHours


class DiningLocation(AirtableRecordMixin, SourceTrackingMixin, Base):
    __tablename__ = "dining_locations"

    dining_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Optional: a dining spot can be outside any building. If its building is deleted,
    # the dining location stays and building_id is cleared.
    building_id: Mapped[int | None] = mapped_column(
        ForeignKey("buildings.building_id", ondelete="SET NULL"), index=True
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    address: Mapped[str | None] = mapped_column(String)
    description: Mapped[str | None] = mapped_column(Text)
    location: Mapped[WKBElement] = mapped_column(
        Geometry("POINT", srid=4326), nullable=False
    )
    accepts_husky_dollars: Mapped[bool | None] = mapped_column(Boolean)
    accepts_dining_dollars: Mapped[bool | None] = mapped_column(Boolean)

    building: Mapped["Building | None"] = relationship(
        back_populates="dining_locations"
    )
    opening_hours: Mapped[list["OpeningHours"]] = relationship(
        back_populates="dining_location",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    categories: Mapped[list["Category"]] = relationship(
        secondary=dining_categories, back_populates="dining_locations"
    )
