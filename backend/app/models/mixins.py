from datetime import datetime

from sqlalchemy import DateTime, String
from sqlalchemy.orm import Mapped, mapped_column


class SourceTrackingMixin:
    """Adds where a row's data came from and when someone last confirmed it is still accurate."""

    source: Mapped[str] = mapped_column(String, nullable=False)
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AirtableRecordMixin:
    """Links a row to its record in the Forge Campus Data Airtable base.

    external_id is the record's stable ID from Airtable (e.g. BLDG_SNELL), used to match rows when
    importing. It is empty for rows that only exist in the seed data. record_state is copied as is
    from Airtable's editorial status (e.g. draft, ready, complete).
    """

    external_id: Mapped[str | None] = mapped_column(String, unique=True)
    record_state: Mapped[str | None] = mapped_column(String)
