from sqlalchemy import insert

from app.models.associations import entrance_buildings

SNELL = {
    "building_id": 1,
    "name": "Snell Library",
    "abbreviation": "SL",
    "address": "360 Huntington Ave, Boston, MA 02115",
    "description": "Main campus library with study spaces, printers, and the Digital Media Commons.",
    "latitude": 42.3384,
    "longitude": -71.088,
    "number_of_floors": 4,
    "categories": ["CAT_STUDY_SPACE"],
}


def test_list_buildings(db_client):
    response = db_client.get("/buildings")
    assert response.status_code == 200
    buildings = response.json()
    assert [b["building_id"] for b in buildings] == [1, 2, 3, 4]
    assert buildings[0] == SNELL


def test_get_building(db_client):
    response = db_client.get("/buildings/1")
    assert response.status_code == 200
    assert response.json() == SNELL


def test_get_building_not_found(db_client):
    response = db_client.get("/buildings/999")
    assert response.status_code == 404
    assert response.json() == {"detail": "Building not found"}


def test_list_building_entrances(db_client):
    response = db_client.get("/buildings/1/entrances")
    assert response.status_code == 200
    entrances = response.json()
    assert [e["entrance_id"] for e in entrances] == [1, 2]
    assert entrances[0] == {
        "entrance_id": 1,
        "building_ids": [1],
        "name": "Main entrance facing Centennial Common",
        "approach_type": None,
        "latitude": 42.3386,
        "longitude": -71.0882,
    }


def test_shared_entrance_lists_every_building(db, db_client):
    # Entrance 4 is Richards Hall's (building 3); also link it to Curry (building 2).
    db.execute(insert(entrance_buildings).values(entrance_id=4, building_id=2))
    db.flush()

    curry = db_client.get("/buildings/2/entrances").json()
    assert [(e["entrance_id"], e["building_ids"]) for e in curry] == [(3, [2]), (4, [2, 3])]
    richards = db_client.get("/buildings/3/entrances").json()
    assert [(e["entrance_id"], e["building_ids"]) for e in richards] == [(4, [2, 3])]


def test_list_building_entrances_not_found(db_client):
    response = db_client.get("/buildings/999/entrances")
    assert response.status_code == 404
    assert response.json() == {"detail": "Building not found"}


def test_buildings_list_their_categories(db_client):
    by_id = {
        b["building_id"]: b["categories"] for b in db_client.get("/buildings").json()
    }
    # Curry has no type yet; Richards and ISEC are academic.
    assert by_id == {
        1: ["CAT_STUDY_SPACE"],
        2: [],
        3: ["CAT_BUILDING_ACADEMIC"],
        4: ["CAT_BUILDING_ACADEMIC"],
    }
