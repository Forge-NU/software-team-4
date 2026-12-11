from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.chat_reply import NO_INFO, apply_decision, fallback
from app.chat_search import CampusPlace, search_places
from app.routers import chat

app = FastAPI()
app.include_router(chat.router)
client = TestClient(app)

SNELL = CampusPlace("Snell Library", 1, "Snell Library", "360 Huntington Ave", "building",
                    "Snell Library SL Main campus library with study spaces, printers")
EQUATOR = CampusPlace("Snell Library Equator Coffees", 1, "Snell Library", "Husky dollars", "dining",
                      "Snell Library Equator Coffees coffee")
RESTROOM = CampusPlace("Snell Library First Floor Restroom", 1, "Snell Library", "Floor 1", "bathroom",
                       "Snell Library First Floor Restroom")


def test_search_matches_a_building_description():
    names = [place.name for place in search_places([SNELL, EQUATOR], "where is the library")]
    assert names[0] == "Snell Library"


def test_search_prefers_the_named_category_without_dropping_other_matches():
    names = [place.name for place in search_places([SNELL, EQUATOR, RESTROOM], "coffee and a library")]
    assert names[0] == "Snell Library Equator Coffees"
    assert "Snell Library" in names


def test_search_does_not_match_a_keyword_inside_another_word():
    assert search_places([SNELL], "is there a seat open?") == []


def test_a_generic_place_word_does_not_wipe_the_category():
    names = [place.name for place in search_places([SNELL, EQUATOR, RESTROOM], "coffee spots on campus")]
    assert names[0] == "Snell Library Equator Coffees"


def test_food_question_returns_dining_when_the_word_is_not_in_the_name():
    names = [place.name for place in search_places([SNELL, EQUATOR, RESTROOM], "where can i get food on campus")]
    assert names == ["Snell Library Equator Coffees"]


def test_a_short_word_does_not_match_a_longer_one():
    career = CampusPlace("Co-op Career Fair", 2, "", "Curry", "event", "Co-op Career Fair career")
    assert search_places([career], "where can I park my car") == []


def test_every_word_beyond_the_category_has_to_match():
    richards = CampusPlace("Richards Hall", 3, "Richards Hall", "classrooms", "building", "Richards Hall academic classrooms")
    assert search_places([richards], "residence hall") == []


def test_model_choice_drops_places_that_are_not_in_the_catalog():
    places, missing, reply = apply_decision(
        {"names": ["Snell Library Equator Coffees", "The Moon Cafe"], "missing": False, "reply": "Equator has coffee."},
        [SNELL, EQUATOR],
    )
    assert [place.name for place in places] == ["Snell Library Equator Coffees"]
    assert missing is False
    assert reply == "Equator has coffee."


def test_a_building_question_drops_places_from_earlier_turns():
    richards = CampusPlace("Richards Hall", 3, "Richards Hall", "classrooms", "building", "Richards Hall academic")
    restroom = CampusPlace(
        "Richards Hall First Floor Restroom", 3, "Richards Hall", "Floor 1 · Room 105", "bathroom",
        "Richards Hall First Floor Restroom",
    )
    curry = CampusPlace("Curry", 2, "Curry Student Center", "dining dollars", "dining", "Curry food")
    iv = CampusPlace("IV Campus Roots", None, "", "dining dollars", "dining", "IV Campus Roots", aliases="IV")
    places, _missing, reply = apply_decision(
        {
            "names": [
                restroom.name,
                EQUATOR.name,
                curry.name,
                SNELL.name,
                "Curry Student Center",
                iv.name,
            ],
            "missing": False,
            "reply": "Yes. Richards Hall has a restroom on the first floor in Room 105.",
        },
        [SNELL, EQUATOR, RESTROOM, richards, restroom, curry, iv],
        message="I have a class in Richard's hall, does it have any bathrooms?",
        history=[],
    )
    assert [place.name for place in places] == [restroom.name]
    assert reply.startswith("Yes. Richards Hall")


def test_model_reply_is_kept_when_the_detail_is_missing():
    _places, missing, reply = apply_decision(
        {
            "names": ["Snell Library Equator Coffees"],
            "missing": True,
            "reply": "I don't have dietary details. Equator is the coffee shop I can see.",
        },
        [SNELL, EQUATOR],
        message="any vegetarian options",
    )
    assert missing is True
    assert reply.startswith("I don't have dietary details.")


def test_model_choice_with_no_catalog_names_says_it_has_no_info():
    places, _missing, reply = apply_decision({"names": [], "missing": False, "reply": "Try the moon."}, [SNELL])
    assert places == []
    assert reply == NO_INFO


def test_alumni_center_is_on_the_sixth_floor_of_columbus_place(db_client, monkeypatch):
    monkeypatch.setattr("app.chat_reply.decide", lambda *args, **kwargs: {"names": [], "missing": False, "reply": NO_INFO})
    response = db_client.post("/chat", json={"message": "Where's the alumni center?"})
    assert response.status_code == 200
    body = response.json()
    assert "Columbus Place" in body["reply"]
    assert any("Alumni Center" in item["name"] for item in body["suggestions"])
    named = db_client.post("/chat", json={"message": "Northeastern Alumni Center"})
    assert "Columbus Place" in named.json()["reply"]


def test_unknown_question_has_no_places():
    assert search_places([SNELL, EQUATOR], "hello") == []
    assert fallback([]) == NO_INFO


def test_fallback_names_the_matches():
    assert "Snell Library" in fallback([SNELL])


def test_library_question_uses_the_database(db_client, monkeypatch):
    monkeypatch.setattr("app.chat_reply.decide", lambda *args, **kwargs: None)
    response = db_client.post("/chat", json={"message": "where is the library?"})
    assert response.status_code == 200
    body = response.json()
    assert "Snell Library" in body["reply"]
    assert 1 in [item["building_id"] for item in body["suggestions"]]
    assert set(body["suggestions"][0]) == {"name", "building_id", "detail"}


def test_food_question_uses_dining_locations(db_client, monkeypatch):
    monkeypatch.setattr("app.chat_reply.decide", lambda *args, **kwargs: None)
    response = db_client.post("/chat", json={"message": "Where can i get food on campus"})
    assert response.status_code == 200
    body = response.json()
    assert body["reply"] != NO_INFO
    assert body["suggestions"]
    assert any("Equator" in item["name"] or "food" in item["detail"].lower() or "dining" in item["detail"].lower() or "Husky" in item["detail"] or "dollar" in item["detail"].lower() for item in body["suggestions"])


def test_follow_up_keeps_the_places_when_the_detail_is_missing(db_client, monkeypatch):
    monkeypatch.setattr("app.chat_reply.decide", lambda *args, **kwargs: None)
    response = db_client.post("/chat", json={
        "message": "Are there any vegetarian friendly places?",
        "history": [
            {"role": "user", "content": "Where can i get food on campus"},
            {"role": "assistant", "content": "You can find Curry."},
        ],
    })
    assert response.status_code == 200
    body = response.json()
    assert body["reply"].startswith("I don't have that detail.")
    assert "vegetarian" not in body["reply"].lower()
    assert {item["name"] for item in body["suggestions"]} & {
        "Curry", "Snell Library Equator Coffees", "The Market", "Popeyes", "Choolaah", "Kigo Kitchen",
    }


def test_a_new_question_does_not_reuse_the_previous_places(db_client, monkeypatch):
    monkeypatch.setattr("app.chat_reply.decide", lambda *args, **kwargs: None)
    response = db_client.post("/chat", json={
        "message": "where is the gym",
        "history": [{"role": "user", "content": "Where can i get food on campus"}],
    })
    assert response.status_code == 200
    assert response.json()["reply"] == NO_INFO
    assert response.json()["suggestions"] == []


def test_gender_neutral_uses_the_category_label(db_client, monkeypatch):
    monkeypatch.setattr("app.chat_reply.decide", lambda *args, **kwargs: None)
    response = db_client.post("/chat", json={"message": "where is a gender neutral bathroom"})
    assert response.status_code == 200
    names = [item["name"] for item in response.json()["suggestions"]]
    assert names
    assert all("Family" in name or "First Floor" in name or "Third Floor" in name for name in names)
    assert all("Lower Level" not in name for name in names)


def test_chat_uses_the_updated_campus_directory(db_client, monkeypatch):
    monkeypatch.setattr("app.chat_reply.decide", lambda *args, **kwargs: None)
    response = db_client.post("/chat", json={"message": "where is Cabot"})
    assert response.status_code == 200
    names = [item["name"] for item in response.json()["suggestions"]]
    assert "Cabot Physical Education Center" in names
    food = db_client.post("/chat", json={"message": "where is Popeyes"})
    assert any(item["name"] == "Popeyes" for item in food.json()["suggestions"])


def test_a_place_without_a_building_is_still_suggested(db_client, monkeypatch):
    monkeypatch.setattr("app.chat_reply.decide", lambda *args, **kwargs: None)
    response = db_client.post("/chat", json={"message": "what is IV"})
    assert response.status_code == 200
    body = response.json()
    assert any(item["name"] == "IV Campus Roots" for item in body["suggestions"])
    assert "IV Campus Roots" in body["reply"]


def test_unknown_message_says_it_has_no_info(db_client, monkeypatch):
    monkeypatch.setattr("app.chat_reply.decide", lambda *args, **kwargs: None)
    response = db_client.post("/chat", json={"message": "hello"})
    assert response.status_code == 200
    assert response.json()["reply"] == NO_INFO
    assert response.json()["suggestions"] == []


def test_empty_message_is_422():
    assert client.post("/chat", json={"message": ""}).status_code == 422


def test_blank_message_is_422():
    assert client.post("/chat", json={"message": "   "}).status_code == 422


def test_missing_message_is_422():
    assert client.post("/chat", json={}).status_code == 422
