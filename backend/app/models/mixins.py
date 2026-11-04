from datetime import datetime

from sqlalchemy import DateTime, String
from sqlalchemy.orm import Mapped, mapped_column


class SourceTrackingMixin:
    """Adds where a row's data came from and when someone last confirmed it is still accurate."""

    source: Mapped[str] = mapped_column(String, nullable=False)
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
