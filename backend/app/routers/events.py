from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select

from app.core.db import DbSession
from app.models import Event as EventRow
from app.schemas.event import Event, EventCategory

router = APIRouter(prefix="/events", tags=["events"])


@router.get("", response_model=list[Event])
def list_events(
    db: DbSession,
    category: EventCategory | None = None,
    building_id: int | None = None,
    include_past: bool = False,
):
    query = select(EventRow).order_by(EventRow.start_time, EventRow.event_id)
    # An event counts as past once it has ended, so ones happening right now still show.
    if not include_past:
        query = query.where(EventRow.end_time >= func.now())
    if category is not None:
        query = query.where(EventRow.category == category)
    if building_id is not None:
        query = query.where(EventRow.building_id == building_id)
    return db.scalars(query).all()


@router.get("/{event_id}", response_model=Event)
def get_event(event_id: int, db: DbSession):
    event = db.get(EventRow, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return event
