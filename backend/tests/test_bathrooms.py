from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers import bathrooms

app = FastAPI()
app.include_router(bathrooms.router)
client = TestClient(app)


def test_list_bathrooms_returns_all():
    response = client.get("/bathrooms")
    assert response.status_code == 200
    assert [b["bathroom_id"] for b in response.json()] == [1, 2, 3, 4, 5, 6, 7, 8]


def test_list_bathrooms_has_frontend_fields():
    bathroom = client.get("/bathrooms").json()[0]
    assert set(bathroom) == {
        "bathroom_id",
        "building_id",
        "name",
        "floor",
        "room_number",
        "location_description",
        "is_accessible",
        "is_gender_neutral",
    }


def test_filter_by_building_id():
    response = client.get("/bathrooms", params={"building_id": 1})
    assert response.status_code == 200
    assert [b["bathroom_id"] for b in response.json()] == [1, 2, 3, 8]


def test_filter_by_floor():
    response = client.get("/bathrooms", params={"floor": 1})
    assert [b["bathroom_id"] for b in response.json()] == [2, 4, 6, 8]
    response = client.get("/bathrooms", params={"floor": -1})
    assert [b["bathroom_id"] for b in response.json()] == [1]


def test_filter_by_building_id_and_floor():
    response = client.get("/bathrooms", params={"building_id": 2, "floor": 1})
    assert [b["bathroom_id"] for b in response.json()] == [4]


def test_filter_by_building_id_and_floor_returns_multiple_on_same_floor():
    response = client.get("/bathrooms", params={"building_id": 1, "floor": 1})
    assert [b["bathroom_id"] for b in response.json()] == [2, 8]


def test_filters_with_no_match_return_empty_list():
    response = client.get("/bathrooms", params={"building_id": 4, "floor": 1})
    assert response.status_code == 200
    assert response.json() == []


def test_non_int_filter_is_422():
    assert client.get("/bathrooms", params={"floor": "top"}).status_code == 422
    assert client.get("/bathrooms", params={"building_id": "x"}).status_code == 422


def test_get_bathroom():
    response = client.get("/bathrooms/7")
    assert response.status_code == 200
    assert response.json()["name"] == "ISEC Third Floor Restroom"


def test_get_bathroom_not_found():
    response = client.get("/bathrooms/999")
    assert response.status_code == 404
    assert response.json() == {"detail": "Bathroom not found"}


def test_bathroom_routes_registered_in_main_app():
    from app.main import app as main_app

    paths = main_app.openapi()["paths"]
    assert "/bathrooms" in paths
    assert "/bathrooms/{bathroom_id}" in paths
