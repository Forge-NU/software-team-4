from fastapi import APIRouter, HTTPException

from app.data.events import EVENTS, find_event
from app.schemas.event import Event, EventCategory

router = APIRouter(prefix="/events", tags=["events"])


@router.get("", response_model=list[Event])
def list_events(category: EventCategory | None = None, building_id: int | None = None):
    return [
        e
        for e in EVENTS
        if (category is None or e.category == category)
        and (building_id is None or e.building_id == building_id)
    ]


@router.get("/{event_id}", response_model=Event)
def get_event(event_id: int):
    event = find_event(event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return event
