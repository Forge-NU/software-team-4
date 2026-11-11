from typing import TYPE_CHECKING

from sqlalchemy import Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.associations import building_resource_types, place_resource_types
from app.models.mixins import AirtableRecordMixin, SourceTrackingMixin

if TYPE_CHECKING:
    from app.models.building import Building
    from app.models.place import Place


class ResourceType(AirtableRecordMixin, SourceTrackingMixin, Base):
    """A kind of service, such as printing or scanning, that a building or place offers.

    This says a building has printing at all; a specific printer is a Place.
    """

    __tablename__ = "resource_types"

    resource_type_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    label: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)

    buildings: Mapped[list["Building"]] = relationship(
        secondary=building_resource_types, back_populates="resource_types"
    )
    places: Mapped[list["Place"]] = relationship(
        secondary=place_resource_types, back_populates="resource_types"
    )
