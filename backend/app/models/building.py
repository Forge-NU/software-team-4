from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.mixins import SourceTrackingMixin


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
