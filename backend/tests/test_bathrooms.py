import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from geoalchemy2 import WKTElement
from sqlalchemy import delete
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.db import engine, get_db
from app.initial_data import SEED_DIR, read_rows
from app.models import Building, Category, Place
from app.models.associations import place_categories
from app.routers import bathrooms

app = FastAPI()
app.include_router(bathrooms.router)

BUILDING_A = 9001
BUILDING_B = 9002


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
    session.execute(delete(place_categories))
    session.execute(delete(Place))
    session.execute(delete(Category))
    yield session
    session.close()
    transaction.rollback()
    connection.close()


def make_building(building_id):
    return Building(
        building_id=building_id,
        name=f"Test Hall {building_id}",
        location=WKTElement("POINT(-71.088 42.338)", srid=4326),
        source="test",
    )


def make_place(place_id, building_id, floor, is_accessible, categories):
    return Place(
        place_id=place_id,
        building_id=building_id,
        name=f"Place {place_id}",
        description="Test place",
        floor=floor,
        room_number=f"{place_id}A",
        is_accessible=is_accessible,
        source="test",
        categories=categories,
    )


@pytest.fixture
def client(db):
    db.add_all([make_building(BUILDING_A), make_building(BUILDING_B)])
    restroom = Category(
        category_id=1,
        external_id="CAT_RESTROOM",
        label="Restrooms",
        applies_to="place",
        source="test",
    )
    gender_neutral = Category(
        category_id=2,
        external_id="CAT_RESTROOM_GENDER_NEUTRAL",
        label="Gender-neutral restrooms",
        applies_to="place",
        parent=restroom,
        source="test",
    )
    printer = Category(
        category_id=3,
        external_id="CAT_PRINTER",
        label="Printers",
        applies_to="place",
        source="test",
    )
    db.add_all(
        [
            make_place(1, BUILDING_A, 1, True, [restroom]),
            make_place(2, BUILDING_A, 2, False, [restroom, gender_neutral]),
            # Tagged only with the child category; still a restroom.
            make_place(3, BUILDING_A, 1, None, [gender_neutral]),
            make_place(4, BUILDING_B, 1, True, [restroom]),
            make_place(5, BUILDING_A, 1, True, [printer]),  # not a restroom
            make_place(6, BUILDING_B, -1, None, [restroom]),
        ]
    )
    db.flush()

    app.dependency_overrides[get_db] = lambda: db
    yield TestClient(app)
    app.dependency_overrides.clear()


def ids(response):
    assert response.status_code == 200
    return [b["id"] for b in response.json()]


def test_lists_only_restrooms(client):
    assert ids(client.get("/bathrooms")) == [1, 2, 3, 4, 6]


def test_response_fields(client):
    bathroom = client.get("/bathrooms/1").json()
    assert bathroom == {
        "id": 1,
        "building_id": BUILDING_A,
        "name": "Place 1",
        "floor": 1,
        "room_number": "1A",
        "description": "Test place",
        "availability_note": None,
        "is_accessible": True,
        "is_gender_neutral": False,
        # No point of its own, so it uses the building's.
        "latitude": pytest.approx(42.338),
        "longitude": pytest.approx(-71.088),
    }


def test_own_location_wins_over_building(client, db):
    place = db.get(Place, 4)
    place.location = WKTElement("POINT(-71.0891 42.3401)", srid=4326)
    db.flush()
    bathroom = client.get("/bathrooms/4").json()
    assert (bathroom["latitude"], bathroom["longitude"]) == (
        pytest.approx(42.3401),
        pytest.approx(-71.0891),
    )


def test_location_is_null_without_a_building(client, db):
    db.get(Place, 6).building_id = None
    db.flush()
    db.expire_all()
    bathroom = client.get("/bathrooms/6").json()
    assert bathroom["latitude"] is None and bathroom["longitude"] is None


def test_is_gender_neutral_comes_from_category(client):
    by_id = {b["id"]: b for b in client.get("/bathrooms").json()}
    assert [i for i, b in by_id.items() if b["is_gender_neutral"]] == [2, 3]


def test_unchecked_accessibility_is_null(client):
    by_id = {b["id"]: b for b in client.get("/bathrooms").json()}
    assert by_id[3]["is_accessible"] is None
    assert by_id[2]["is_accessible"] is False


def test_filter_by_building_id(client):
    assert ids(client.get("/bathrooms", params={"building_id": BUILDING_B})) == [4, 6]


def test_filter_by_floor(client):
    assert ids(client.get("/bathrooms", params={"floor": 1})) == [1, 3, 4]
    assert ids(client.get("/bathrooms", params={"floor": -1})) == [6]


def test_filter_by_building_id_and_floor(client):
    params = {"building_id": BUILDING_A, "floor": 1}
    assert ids(client.get("/bathrooms", params=params)) == [1, 3]


def test_filters_with_no_match_return_empty_list(client):
    assert ids(client.get("/bathrooms", params={"floor": 9})) == []


def test_non_int_filter_is_422(client):
    assert client.get("/bathrooms", params={"floor": "top"}).status_code == 422
    assert client.get("/bathrooms", params={"building_id": "x"}).status_code == 422


def test_get_bathroom_not_found(client):
    response = client.get("/bathrooms/999")
    assert response.status_code == 404
    assert response.json() == {"detail": "Bathroom not found"}


def test_get_non_restroom_place_is_404(client):
    assert client.get("/bathrooms/5").status_code == 404


def test_bathroom_routes_registered_in_main_app():
    from app.main import app as main_app

    paths = main_app.openapi()["paths"]
    assert "/bathrooms" in paths
    assert "/bathrooms/{bathroom_id}" in paths


def test_seed_csvs():
    categories = {
        row["category_id"]: row
        for _, row in read_rows(Category.__table__, SEED_DIR / "categories.csv")
    }
    places = [row for _, row in read_rows(Place.__table__, SEED_DIR / "places.csv")]
    links = [
        row for _, row in read_rows(place_categories, SEED_DIR / "place_categories.csv")
    ]

    restroom_ids = {
        cid
        for cid, row in categories.items()
        if row["external_id"] in {bathrooms.RESTROOM, bathrooms.GENDER_NEUTRAL}
    }
    assert len(restroom_ids) == 2
    for row in categories.values():
        assert row["parent_id"] is None or row["parent_id"] in categories
    place_ids = {row["place_id"] for row in places}
    for link in links:
        assert link["place_id"] in place_ids
        assert link["category_id"] in categories
    restroom_places = {
        link["place_id"] for link in links if link["category_id"] in restroom_ids
    }
    assert len(restroom_places) == 8
