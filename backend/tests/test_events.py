from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from geoalchemy2 import WKTElement
from sqlalchemy import delete
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.db import engine, get_db
from app.initial_data import SEED_DIR, read_rows
from app.models import Building, Event
from app.routers import events

app = FastAPI()
app.include_router(events.router)

NOW = datetime.now(UTC)
TEST_BUILDING_ID = 9001


@pytest.fixture
def db():
    """Each test runs in a transaction that gets rolled back, so the local data is left alone."""
    try:
        connection = engine.connect()
    except OperationalError:
        pytest.skip(
            "needs the local database: docker compose up -d, then alembic upgrade head"
        )
    transaction = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    session.execute(delete(Event))
    yield session
    session.close()
    transaction.rollback()
    connection.close()


def make_event(event_id, start, hours=2, category="career", building_id=None):
    return Event(
        event_id=event_id,
        title=f"Event {event_id}",
        description="Test event",
        building_id=building_id,
        location_name="Test Hall",
        start_time=start,
        end_time=start + timedelta(hours=hours),
        category=category,
        source="test",
    )


@pytest.fixture
def client(db):
    db.add(
        Building(
            building_id=TEST_BUILDING_ID,
            name="Test Hall",
            location=WKTElement("POINT(-71.088 42.338)", srid=4326),
            source="test",
        )
    )
    db.add_all(
        [
            make_event(1, NOW - timedelta(days=1)),  # already over
            make_event(
                2,
                NOW + timedelta(days=3),
                category="clubs",
                building_id=TEST_BUILDING_ID,
            ),
            make_event(3, NOW + timedelta(days=1), building_id=TEST_BUILDING_ID),
            make_event(4, NOW + timedelta(days=2)),
            make_event(5, NOW - timedelta(hours=1), category="social"),  # happening now
        ]
    )
    db.flush()

    app.dependency_overrides[get_db] = lambda: db
    yield TestClient(app)
    app.dependency_overrides.clear()


def ids(response):
    assert response.status_code == 200
    return [e["id"] for e in response.json()]


def test_list_hides_past_events_and_sorts_by_start_time(client):
    assert ids(client.get("/events")) == [5, 3, 4, 2]


def test_include_past(client):
    assert ids(client.get("/events", params={"include_past": True})) == [1, 5, 3, 4, 2]


def test_list_events_has_frontend_fields(client):
    event = client.get("/events").json()[0]
    assert set(event) == {
        "id",
        "title",
        "description",
        "location_name",
        "building_id",
        "start_time",
        "end_time",
        "category",
    }


def test_times_keep_their_time_zone(client):
    event = client.get("/events/3").json()
    start = datetime.fromisoformat(event["start_time"])
    assert start.tzinfo is not None
    assert start == NOW + timedelta(days=1)


def test_filter_by_category(client):
    assert ids(client.get("/events", params={"category": "career"})) == [3, 4]


def test_filter_by_building_id(client):
    assert ids(client.get("/events", params={"building_id": TEST_BUILDING_ID})) == [
        3,
        2,
    ]


def test_filter_by_category_and_building_id(client):
    params = {"category": "career", "building_id": TEST_BUILDING_ID}
    assert ids(client.get("/events", params=params)) == [3]
    params = {"category": "sports", "building_id": TEST_BUILDING_ID}
    assert ids(client.get("/events", params=params)) == []


def test_unknown_category_is_422(client):
    response = client.get("/events", params={"category": "bogus"})
    assert response.status_code == 422


def test_get_event(client):
    response = client.get("/events/2")
    assert response.status_code == 200
    assert response.json()["title"] == "Event 2"
    assert response.json()["building_id"] == TEST_BUILDING_ID


def test_get_past_event_still_works(client):
    assert client.get("/events/1").status_code == 200


def test_get_event_not_found(client):
    response = client.get("/events/999")
    assert response.status_code == 404
    assert response.json() == {"detail": "Event not found"}


def test_seed_csv():
    rows = [row for _, row in read_rows(Event.__table__, SEED_DIR / "events.csv")]
    assert len(rows) == 34
    assert {row["category"] for row in rows} == {"career", "clubs", "social", "sports"}
    for row in rows:
        assert row["source"]
        assert row["start_time"].tzinfo is not None
        assert row["end_time"] >= row["start_time"]
        assert row["category"] in {"career", "clubs", "social", "sports"}
