from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers import events

app = FastAPI()
app.include_router(events.router)
client = TestClient(app)


def test_list_events_returns_all():
    response = client.get("/events")
    assert response.status_code == 200
    assert [e["id"] for e in response.json()] == [1, 2, 3, 4, 5]


def test_list_events_has_frontend_fields():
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


def test_filter_by_category():
    response = client.get("/events", params={"category": "career"})
    assert response.status_code == 200
    events_ = response.json()
    assert len(events_) == 2
    assert all(e["category"] == "career" for e in events_)


def test_filter_by_building_id():
    response = client.get("/events", params={"building_id": 2})
    assert response.status_code == 200
    assert [e["id"] for e in response.json()] == [1]


def test_filter_by_category_and_building_id():
    response = client.get("/events", params={"category": "career", "building_id": 3})
    assert [e["id"] for e in response.json()] == [5]
    response = client.get("/events", params={"category": "sports", "building_id": 3})
    assert response.json() == []


def test_unknown_category_is_422():
    response = client.get("/events", params={"category": "bogus"})
    assert response.status_code == 422


def test_get_event():
    response = client.get("/events/1")
    assert response.status_code == 200
    assert response.json()["title"] == "Co-op Career Fair"


def test_get_event_not_found():
    response = client.get("/events/999")
    assert response.status_code == 404
    assert response.json() == {"detail": "Event not found"}
