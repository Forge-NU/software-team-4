from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.mixins import SourceTrackingMixin


class Event(SourceTrackingMixin, Base):
    __tablename__ = "events"
    __table_args__ = (
        # Same categories as EventCategory in app/schemas/event.py.
        CheckConstraint(
            "category IN ('career', 'clubs', 'social', 'sports')",
            name="ck_events_category",
        ),
        CheckConstraint("end_time >= start_time", name="ck_events_end_after_start"),
    )

    event_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    building_id: Mapped[int | None] = mapped_column(
        ForeignKey("buildings.building_id", ondelete="SET NULL"), index=True
    )
    location_name: Mapped[str] = mapped_column(String, nullable=False)
    start_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    category: Mapped[str] = mapped_column(String, nullable=False)
    source_url: Mapped[str | None] = mapped_column(String)
