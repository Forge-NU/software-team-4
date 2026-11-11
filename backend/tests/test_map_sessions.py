from copy import deepcopy

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import campus_inventory
from app.campus_inventory import campus_data, resolve_building
from app.main import app
from app.routers import map_sessions


@pytest.fixture
def bridge(monkeypatch):
    now = [100.0]
    store = map_sessions.SessionStore(clock=lambda: now[0])
    monkeypatch.setattr(map_sessions, "store", store)
    with TestClient(app) as client:
        yield client, store, now


def command(client, name="Richards_Hall", verb="/entrances"):
    result = client.post("/map/sessions/campus/commands", json={"command": f"{verb} {name}"})
    assert result.status_code == 202, result.text
    return result.json()


def frame(client, client_id="map-one"):
    result = client.get(f"/map/sessions/campus?client_id={client_id}")
    assert result.status_code == 200
    state = result.json()
    selection = state["selection"]
    center = selection["building"]["center"]
    west, south, east, north = selection["bounds"]
    return {
        "client_id": client_id,
        "epoch": state["epoch"],
        "revision": state["revision"],
        "entrance_ids": [f["id"] for f in state["selection"]["entrances"]["features"]],
        "bounds": [min(west, center[0]), min(south, center[1]), max(east, center[0]), max(north, center[1])],
        "center": center,
        "center_pixel": [160, 148],
        "viewport": {"width": 320, "height": 296},
        "renderer": "web",
    }


def test_corrected_inventory_counts_shared_identity_and_snapshot(bridge):
    client, _, _ = bridge
    selections = []
    for name in ("Richards_Hall", "Hayden_Hall"):
        receipt = command(client, name)
        assert receipt["entrance_count"] == 5
        assert receipt["status"] == "offline"
        assert receipt["source"]["mode"] == "committed_snapshot"
        assert receipt["source"]["fetchCompletedAt"] == "2026-10-28T21:46:03.554Z"
        selections.append(client.get("/map/sessions/campus").json()["selection"])
    assert selections[0]["building"]["center"] == [-71.088767, 42.339922]
    assert selections[1]["building"]["center"] == [-71.088547, 42.339264]
    for selection in selections:
        west, south, east, north = selection["bounds"]
        assert selection["building"]["center"] != [(west + east) / 2, (south + north) / 2]
    entrances = {f["id"]: f for selection in selections for f in selection["entrances"]["features"]}
    assert len(entrances) == 8
    assert sum(f["properties"]["approach_type"] == "steps" for f in entrances.values()) == 7
    ramp = entrances["ENT_HAYDEN_RICHARDS_02"]
    assert ramp["properties"]["building_ids"] == ["BLDG_HAYDEN", "BLDG_RICHARDS"]
    assert ramp["properties"]["step_free_status"] is None
    assert ramp["geometry"]["coordinates"] == [-71.0884345932, 42.3398034077]
    overlays = client.get("/map/sessions/campus").json()["overlays"]
    assert [len(overlays[key]["features"]) for key in ("approaches", "illustrations", "surface_ways")] == [5, 1, 44]
    assert overlays["illustrations"]["features"][0]["properties"]["routable"] is False


@pytest.mark.parametrize("query", ["richards_hall", "  RICHARDS  HALL ", "Richard's Hall", "BLDG_RICHARDS", '"Richards Hall"'])
def test_alias_name_normalization(bridge, query):
    client, _, _ = bridge
    assert command(client, query, "/enterances")["building"]["id"] == "BLDG_RICHARDS"


@pytest.mark.parametrize("text,status", [("/unknown Richards_Hall", 422), ("/entrances", 422), ("/entrances unknown", 404), ("/entrances Rich", 404)])
def test_invalid_command_never_changes_current_revision(bridge, text, status):
    client, _, _ = bridge
    receipt = command(client)
    response = client.post("/map/sessions/campus/commands", json={"command": text})
    assert response.status_code == status
    assert client.get("/map/sessions/campus").json()["revision"] == receipt["revision"]


def test_ambiguous_name_reports_candidates_without_guessing():
    inventory = deepcopy(campus_data()["inventory"])
    inventory["buildings"].append({"building_id": "BLDG_OTHER", "name": "Richard's Hall"})
    with pytest.raises(HTTPException) as error:
        resolve_building(inventory, "Richards Hall")
    assert error.value.status_code == 409
    assert len(error.value.detail["candidates"]) == 2


@pytest.mark.parametrize("longitude,latitude", [
    (None, 42), ("-71.08", 42), (True, 42), (float("nan"), 42),
    (float("inf"), 42), (181, 42), (-71, None), (-71, 91), (-71, 86),
])
def test_invalid_building_center_is_actionable_and_never_replaced_by_doorway_midpoint(bridge, monkeypatch, longitude, latitude):
    client, _, _ = bridge
    data = deepcopy(campus_data())
    building = next(b for b in data["inventory"]["buildings"] if b["building_id"] == "BLDG_RICHARDS")
    building.update(longitude=longitude, latitude=latitude)
    monkeypatch.setattr(campus_inventory, "campus_data", lambda: data)
    response = client.post("/map/sessions/campus/commands", json={"command": "/enterances Richards_Hall"})
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "invalid_building_coordinates"
    assert "Correct the Buildings coordinates" in response.json()["detail"]["message"]
    assert client.get("/map/sessions/campus").json()["revision"] == 0


def test_building_center_accepts_numeric_zero_and_requires_both_fields(bridge, monkeypatch):
    client, _, _ = bridge
    data = deepcopy(campus_data())
    building = next(b for b in data["inventory"]["buildings"] if b["building_id"] == "BLDG_RICHARDS")
    building.update(longitude=0, latitude=0)
    monkeypatch.setattr(campus_inventory, "campus_data", lambda: data)
    assert command(client)["building"]["center"] == [0, 0]
    del building["longitude"]
    result = client.post("/map/sessions/campus/commands", json={"command": "/entrances Richards_Hall"})
    assert result.status_code == 422
    assert client.get("/map/sessions/campus").json()["revision"] == 1


def test_only_matching_live_render_ack_applies_and_repeat_requires_new_ack(bridge):
    client, _, now = bridge
    first = command(client)
    ack = frame(client)
    assert client.get("/map/sessions/campus/status").json()["status"] == "queued"
    assert client.post("/map/sessions/campus/ack", json=ack).json()["status"] == "applied"
    repeated = command(client)
    assert repeated["revision"] == first["revision"] + 1
    assert repeated["status"] == "queued"
    assert client.post("/map/sessions/campus/ack", json=ack).status_code == 409
    assert client.get(f"/map/sessions/campus/status?revision={first['revision']}").json()["status"] == "superseded"
    current = frame(client)
    assert client.post("/map/sessions/campus/ack", json=current).status_code == 200
    now[0] += map_sessions.LIVE_SECONDS + 0.1
    assert client.get("/map/sessions/campus/status").json()["status"] == "offline"
    # Reconnect retains the selection, but an expired client must render/ack again.
    assert client.get("/map/sessions/campus?client_id=map-one").json()["status"] == "queued"
    assert client.post("/map/sessions/campus/ack", json=current).json()["status"] == "applied"


@pytest.mark.parametrize("mutation,status", [
    (lambda ack: ack.update(epoch="old-process"), 409),
    (lambda ack: ack.update(client_id="never-polled"), 409),
    (lambda ack: ack["entrance_ids"].append(ack["entrance_ids"][0]), 422),
    (lambda ack: ack["entrance_ids"].pop(), 422),
    (lambda ack: ack["entrance_ids"].__setitem__(0, "ENT_UNRELATED"), 422),
    (lambda ack: ack.update(bounds=[-71, 42, -72, 43]), 422),
    (lambda ack: ack.update(bounds=[ack["bounds"][1], ack["bounds"][0], ack["bounds"][3], ack["bounds"][2]]), 422),
    (lambda ack: ack.update(bounds=[-71.0885, 42.3398, -71.0884, 42.3399]), 422),
    (lambda ack: ack.pop("center"), 422),
    (lambda ack: ack.update(center=[-71.088547, 42.339264]), 422),
    (lambda ack: ack.update(center=[181, 42]), 422),
    (lambda ack: ack.update(center=[-71]), 422),
    (lambda ack: ack.pop("center_pixel"), 422),
    (lambda ack: ack.update(center_pixel=[120, 148]), 422),
    (lambda ack: ack.update(center_pixel=[160, 175]), 422),
    (lambda ack: ack["viewport"].update(width=0), 422),
    (lambda ack: ack.update(renderer="printed-geojson"), 422),
])
def test_rejects_unverified_or_stale_frames(bridge, mutation, status):
    client, _, _ = bridge
    command(client)
    ack = frame(client)
    mutation(ack)
    assert client.post("/map/sessions/campus/ack", json=ack).status_code == status
    assert client.get("/map/sessions/campus/status").json()["status"] == "queued"


def test_full_camera_bounds_and_id_order_independence(bridge):
    client, _, _ = bridge
    command(client)
    ack = frame(client)
    ack["entrance_ids"].reverse()
    ack["bounds"] = [-71.09, 42.33, -71.08, 42.35]
    result = client.post("/map/sessions/campus/ack", json=ack)
    assert result.status_code == 200
    assert result.json()["applied_clients"][0]["viewport"] == {"width": 320, "height": 296}
    assert result.json()["applied_clients"][0]["center"] == [-71.088767, 42.339922]
    assert result.json()["applied_clients"][0]["center_pixel"] == [160, 148]


def test_rejects_bounds_that_omit_building_center_even_when_all_doors_fit(bridge, monkeypatch):
    client, _, _ = bridge
    data = deepcopy(campus_data())
    building = resolve_building(data["inventory"], "BLDG_RICHARDS")
    building.update(longitude=-71.1, latitude=42.35)
    monkeypatch.setattr(campus_inventory, "campus_data", lambda: data)
    command(client)
    ack = frame(client)
    ack["bounds"] = client.get("/map/sessions/campus").json()["selection"]["bounds"]
    response = client.post("/map/sessions/campus/ack", json=ack)
    assert response.status_code == 422
    assert "building center" in response.json()["detail"]


def test_live_renderer_can_invalidate_previous_proof_and_ack_fresh_frame(bridge):
    client, _, _ = bridge
    command(client)
    ack = frame(client)
    assert client.post("/map/sessions/campus/ack", json=ack).json()["status"] == "applied"
    unchanged = client.get(
        f"/map/sessions/campus?client_id=map-one&rendered_revision={ack['revision']}"
    ).json()
    assert unchanged["status"] == "applied"
    invalidated = client.get("/map/sessions/campus?client_id=map-one&rendered_revision=0").json()
    assert invalidated["status"] == "queued"
    assert invalidated["live_clients"] == 1
    assert invalidated["applied_clients"] == []
    assert client.post("/map/sessions/campus/ack", json=ack).json()["status"] == "applied"


def test_session_expiry_changes_epoch_rejects_old_ack_and_status(bridge):
    client, _, now = bridge
    receipt = command(client)
    ack = frame(client)
    now[0] += map_sessions.SESSION_TTL_SECONDS + 1
    current = command(client)
    assert current["epoch"] != receipt["epoch"]
    assert client.post("/map/sessions/campus/ack", json=ack).status_code == 409
    assert client.get(f"/map/sessions/campus/status?revision=1&epoch={receipt['epoch']}").status_code == 409


def test_session_and_client_bounds(bridge, monkeypatch):
    client, store, now = bridge
    monkeypatch.setattr(map_sessions, "MAX_SESSIONS", 2)
    monkeypatch.setattr(map_sessions, "MAX_CLIENTS", 2)
    assert client.get("/map/sessions/first").status_code == 200
    assert client.get("/map/sessions/second").status_code == 200
    assert client.get("/map/sessions/third").status_code == 503
    for identifier in ("one", "two"):
        assert client.get(f"/map/sessions/first?client_id={identifier}").status_code == 200
    assert client.get("/map/sessions/first?client_id=three").status_code == 503
    now[0] += map_sessions.LIVE_SECONDS + 1
    assert client.get("/map/sessions/first?client_id=three").status_code == 200
    now[0] += map_sessions.SESSION_TTL_SECONDS + 1
    assert client.get("/map/sessions/third").status_code == 200
    assert len(store.sessions) == 1


def test_existing_buildings_and_health_routes_and_explicit_dev_cors(bridge):
    client, _, _ = bridge
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/buildings").status_code == 200
    allowed = client.get("/map/sessions/campus", headers={"Origin": "http://localhost:8081"})
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:8081"
    other = client.get("/map/sessions/campus", headers={"Origin": "https://unconfigured.example"})
    assert "access-control-allow-origin" not in other.headers


def test_campus_places_come_from_the_airtable_snapshot(bridge):
    client, _, _ = bridge
    result = client.get("/map/campus")
    assert result.status_code == 200, result.text
    body = result.json()
    buildings = [item["name"] for item in body["destinations"] if item["kind"] == "building"]
    assert buildings == ["Hayden Hall", "Richards Hall"]
    assert any(item["id"] == "PLACE_HAYDEN_DUNKIN" for item in body["destinations"])
    assert body["source"]["service"] == "airtable"
    assert len(body["overlays"]["surface_ways"]["features"]) == 44
    entrance_ids = {feature["id"] for feature in body["selection"]["entrances"]["features"]}
    assert {"ENT_HAYDEN_01", "ENT_RICHARDS_02"} <= entrance_ids
    names = {feature["properties"]["name"] for feature in body["places"]["features"]}
    assert {"Hayden Hall", "Richards Hall", "Dunkin Donuts"} <= names
    dunkin = next(feature for feature in body["places"]["features"] if feature["id"] == "PLACE_HAYDEN_DUNKIN")
    assert dunkin["properties"]["category"] == "dining"
    assert dunkin["properties"]["dining_hall"] is False
    assert "Snell Library" not in names
