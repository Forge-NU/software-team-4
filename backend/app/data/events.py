# Placeholder data until the database exists. Copied from the frontend sample events; building_id 5 and 6 aren't in data/seed/buildings.csv yet.

from app.schemas.event import Event

EVENTS: list[Event] = [
    Event(
        id=1,
        title="Co-op Career Fair",
        description="Meet employers hiring for spring and summer co-op cycles. Bring copies of your resume.",
        location_name="Curry Student Center",
        building_id=2,
        start_time="2026-10-27T14:00:00-04:00",
        end_time="2026-10-27T17:00:00-04:00",
        category="career",
    ),
    Event(
        id=2,
        title="Robotics Club Demo Night",
        description="See this semester's builds and talk to members about joining a project team.",
        location_name="Snell Engineering",
        building_id=5,
        start_time="2026-10-27T17:30:00-04:00",
        end_time="2026-10-27T19:30:00-04:00",
        category="clubs",
    ),
    Event(
        id=3,
        title="Husky Book Club Meetup",
        description="Monthly meetup to discuss this month's pick. New members welcome.",
        location_name="Snell Library",
        building_id=1,
        start_time="2026-10-28T19:00:00-04:00",
        end_time="2026-10-28T20:30:00-04:00",
        category="social",
    ),
    Event(
        id=4,
        title="Intramural Basketball Signups",
        description="Form a team or join as a free agent for the winter league.",
        location_name="Cabot Gym",
        building_id=6,
        start_time="2026-10-29T18:00:00-04:00",
        end_time="2026-10-29T20:00:00-04:00",
        category="sports",
    ),
    Event(
        id=5,
        title="Resume Review Drop-in",
        description="Get quick feedback on your resume from a co-op advisor.",
        location_name="Richards Hall",
        building_id=3,
        start_time="2026-10-30T11:00:00-04:00",
        end_time="2026-10-30T13:00:00-04:00",
        category="career",
    ),
]


def find_event(event_id: int) -> Event | None:
    return next((e for e in EVENTS if e.id == event_id), None)
