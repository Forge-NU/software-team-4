from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, Integer, SmallInteger, func, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base

if TYPE_CHECKING:
    from app.models.building import Building
    from app.models.dining_location import DiningLocation
    from app.models.place import Place

SECONDS_PER_DAY = 24 * 60 * 60


class OpeningHours(Base):
    """One opening window on one day of the week, in Boston local time (America/New_York).

    Mirrors Airtable's PlaceHours, which stores one row per set of days; the importer splits each
    of those into a row per day. Times are seconds after midnight, like Airtable's, so "open 24
    hours" is 0 to 86400 and a window past midnight can close after 86400 (e.g. 25200 to 93600 is
    7 AM to 2 AM the next day). A day with no rows is closed.
    """

    __tablename__ = "opening_hours"
    __table_args__ = (
        CheckConstraint(
            "num_nonnulls(building_id, place_id, dining_id) = 1",
            name="ck_opening_hours_one_owner",
        ),
        # 0 is Monday, matching Python's date.weekday().
        CheckConstraint(
            "day_of_week BETWEEN 0 AND 6", name="ck_opening_hours_day_of_week"
        ),
        CheckConstraint(
            f"opens_at >= 0 AND opens_at < {SECONDS_PER_DAY}",
            name="ck_opening_hours_opens_at",
        ),
        CheckConstraint(
            f"closes_at > opens_at AND closes_at <= {2 * SECONDS_PER_DAY}",
            name="ck_opening_hours_closes_at",
        ),
    )

    opening_hours_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Exactly one of these is set.
    building_id: Mapped[int | None] = mapped_column(
        ForeignKey("buildings.building_id", ondelete="CASCADE"), index=True
    )
    place_id: Mapped[int | None] = mapped_column(
        ForeignKey("places.place_id", ondelete="CASCADE"), index=True
    )
    dining_id: Mapped[int | None] = mapped_column(
        ForeignKey("dining_locations.dining_id", ondelete="CASCADE"), index=True
    )
    day_of_week: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    opens_at: Mapped[int] = mapped_column(Integer, nullable=False)
    closes_at: Mapped[int] = mapped_column(Integer, nullable=False)

    building: Mapped["Building | None"] = relationship(back_populates="opening_hours")
    place: Mapped["Place | None"] = relationship(back_populates="opening_hours")
    dining_location: Mapped["DiningLocation | None"] = relationship(
        back_populates="opening_hours"
    )


def opening_hours_column(owner_column, owner_id):
    """Return a sorted opening schedule per owner without multiplying result rows."""
    hours = OpeningHours
    window = func.json_build_object(
        "day_of_week", hours.day_of_week,
        "opens_at", hours.opens_at,
        "closes_at", hours.closes_at,
    )
    return (
        select(func.json_agg(aggregate_order_by(window, hours.day_of_week, hours.opens_at, hours.closes_at)))
        .where(owner_column == owner_id)
        .scalar_subquery()
        .label("opening_hours")
    )
