from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.mixins import SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.building import Building


class AccessibilityFeature(SourceTrackingMixin, Base):
    """An elevator, ramp, automatic door, etc. The schema has no coordinates, only a description and floor."""

    __tablename__ = "accessibility_features"

    accessibility_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Features are deleted along with their building.
    building_id: Mapped[int] = mapped_column(
        ForeignKey("buildings.building_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    feature_type: Mapped[str] = mapped_column(String, nullable=False)
    location_description: Mapped[str | None] = mapped_column(Text)
    floor: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str | None] = mapped_column(String)
    restrictions: Mapped[str | None] = mapped_column(Text)

    building: Mapped["Building"] = relationship(back_populates="accessibility_features")
