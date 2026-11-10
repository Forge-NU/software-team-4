from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.associations import (
    building_categories,
    dining_categories,
    place_categories,
)
from app.models.mixins import AirtableRecordMixin, SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.building import Building
    from app.models.dining_location import DiningLocation
    from app.models.place import Place

APPLIES_TO = ("building", "place", "dining")


class Category(AirtableRecordMixin, SourceTrackingMixin, Base):
    """A filter label such as Libraries, Restrooms or Cafes. Categories can nest (Cafes is under Dining)."""

    __tablename__ = "categories"
    __table_args__ = (
        CheckConstraint(f"applies_to IN {APPLIES_TO}", name="ck_categories_applies_to"),
    )

    category_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    label: Mapped[str] = mapped_column(String, nullable=False)
    # Which kind of row the category is for.
    applies_to: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    # Deleting a parent leaves its children as top-level categories.
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("categories.category_id", ondelete="SET NULL"), index=True
    )

    parent: Mapped["Category | None"] = relationship(
        remote_side=[category_id], back_populates="children"
    )
    children: Mapped[list["Category"]] = relationship(back_populates="parent")
    buildings: Mapped[list["Building"]] = relationship(
        secondary=building_categories, back_populates="categories"
    )
    places: Mapped[list["Place"]] = relationship(
        secondary=place_categories, back_populates="categories"
    )
    dining_locations: Mapped[list["DiningLocation"]] = relationship(
        secondary=dining_categories, back_populates="categories"
    )
