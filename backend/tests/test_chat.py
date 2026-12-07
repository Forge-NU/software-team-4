from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers import chat

app = FastAPI()
app.include_router(chat.router)
client = TestClient(app)


def building_ids(response):
    return [s["building_id"] for s in response.json()["suggestions"]]


def test_dining_reply():
    response = client.post("/chat", json={"message": "Where can I get food?"})
    assert response.status_code == 200
    assert building_ids(response) == [2, 1]


def test_printer_reply():
    response = client.post("/chat", json={"message": "I need to print something"})
    assert response.status_code == 200
    assert building_ids(response) == [1, 2]


def test_bathroom_reply():
    response = client.post("/chat", json={"message": "closest bathroom?"})
    assert response.status_code == 200
    assert building_ids(response) == [2, 1, 3]


def test_keywords_ignore_case():
    response = client.post("/chat", json={"message": "BATHROOM"})
    assert building_ids(response) == [2, 1, 3]


def test_keyword_inside_another_word_does_not_match():
    response = client.post("/chat", json={"message": "is there a seat open?"})
    assert response.json()["suggestions"] == []


def test_unknown_message_gets_default_reply():
    response = client.post("/chat", json={"message": "hello"})
    assert response.status_code == 200
    assert response.json()["reply"].startswith("I can help you find")
    assert response.json()["suggestions"] == []


def test_response_shape():
    body = client.post("/chat", json={"message": "dining"}).json()
    assert set(body) == {"reply", "suggestions"}
    assert set(body["suggestions"][0]) == {"name", "building_id", "detail"}


def test_accepts_history():
    response = client.post(
        "/chat",
        json={
            "message": "and printers?",
            "history": [
                {"role": "user", "content": "where can I eat?"},
                {
                    "role": "assistant",
                    "content": "Here are the closest places to grab food.",
                },
            ],
        },
    )
    assert response.status_code == 200
    assert building_ids(response) == [1, 2]


def test_empty_message_is_422():
    assert client.post("/chat", json={"message": ""}).status_code == 422


def test_blank_message_is_422():
    assert client.post("/chat", json={"message": "   "}).status_code == 422


def test_missing_message_is_422():
    assert client.post("/chat", json={}).status_code == 422
