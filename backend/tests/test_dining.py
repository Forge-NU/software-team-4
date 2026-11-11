from sqlalchemy import update

from app.models import DiningLocation

CURRY = {
    "dining_id": 1,
    "name": "Curry",
    "latitude": 42.3395,
    "longitude": -71.0888,
    "accepts_husky_dollars": True,
    "accepts_dining_dollars": True,
}


def test_list_dining_locations(db_client):
    response = db_client.get("/dining")
    assert response.status_code == 200
    locations = response.json()
    assert [d["dining_id"] for d in locations] == [1, 2, 3]
    assert locations[0] == CURRY


def test_filter_by_accepts_dining_dollars(db_client):
    accepted = db_client.get("/dining", params={"accepts_dining_dollars": True}).json()
    assert [d["dining_id"] for d in accepted] == [1, 3]
    not_accepted = db_client.get("/dining", params={"accepts_dining_dollars": False}).json()
    assert [d["dining_id"] for d in not_accepted] == [2]


def test_unchecked_payment_flags_are_reported_as_false(db, db_client):
    db.execute(
        update(DiningLocation)
        .where(DiningLocation.dining_id == 3)
        .values(accepts_husky_dollars=None, accepts_dining_dollars=None)
    )
    db.flush()

    location = db_client.get("/dining/3").json()
    assert location["accepts_husky_dollars"] is False
    assert location["accepts_dining_dollars"] is False
    not_accepted = db_client.get("/dining", params={"accepts_dining_dollars": False}).json()
    assert [d["dining_id"] for d in not_accepted] == [2, 3]


def test_get_dining_location(db_client):
    response = db_client.get("/dining/1")
    assert response.status_code == 200
    assert response.json() == CURRY


def test_get_dining_location_not_found(db_client):
    response = db_client.get("/dining/999")
    assert response.status_code == 404
    assert response.json() == {"detail": "Dining location not found"}
