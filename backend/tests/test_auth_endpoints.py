import json
from collections.abc import Generator

import httpx
import pytest
from fastapi.testclient import TestClient

from app import auth
from app.auth import Settings, SupabaseAuthClient, get_supabase_auth
from app.main import app

USER = {
    "id": "user-123",
    "email": "student@example.com",
    "is_anonymous": False,
    "user_metadata": {"display_name": "Student"},
}
SESSION = {
    "access_token": "access-token",
    "refresh_token": "refresh-token",
    "expires_in": 3600,
    "token_type": "bearer",
    "user": USER,
}


@pytest.fixture
def api_client() -> Generator[tuple[TestClient, list[httpx.Request]], None, None]:
    requests: list[httpx.Request] = []

    def provider(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.path.endswith("/token"):
            return httpx.Response(200, json=SESSION)
        if request.url.path.endswith("/logout"):
            return httpx.Response(204)
        if request.url.path.endswith("/user") and request.method == "GET":
            if request.headers.get("authorization") != "Bearer access-token":
                return httpx.Response(
                    401,
                    json={"message": "Invalid token"},
                )
            return httpx.Response(200, json=USER)
        if request.url.path.endswith("/user") and request.method == "PUT":
            payload = json.loads(request.content)
            return httpx.Response(
                200,
                json={**USER, "user_metadata": payload["data"]},
            )
        if request.url.path.endswith("/signup"):
            payload = json.loads(request.content)
            if payload:
                return httpx.Response(200, json=SESSION)
            return httpx.Response(
                200,
                json={
                    **SESSION,
                    "user": {
                        "id": "guest-123",
                        "is_anonymous": True,
                        "user_metadata": {},
                    },
                },
            )
        return httpx.Response(404, json={"message": "Not found"})

    auth_client = SupabaseAuthClient(
        "https://example.supabase.co",
        "test-anon-key",
        transport=httpx.MockTransport(provider),
    )

    def override_auth() -> Generator[SupabaseAuthClient, None, None]:
        yield auth_client

    app.dependency_overrides[get_supabase_auth] = override_auth
    with TestClient(app) as client:
        yield client, requests
    app.dependency_overrides.clear()
    auth_client.close()


def test_register(api_client: tuple[TestClient, list[httpx.Request]]) -> None:
    client, requests = api_client

    response = client.post(
        "/auth/register",
        json={"email": "student@example.com", "password": "secure-password"},
    )

    assert response.status_code == 200
    assert response.json()["user"]["id"] == USER["id"]
    assert requests[-1].url.path.endswith("/signup")
    assert requests[-1].headers["apikey"] == "test-anon-key"


def test_login(api_client: tuple[TestClient, list[httpx.Request]]) -> None:
    client, requests = api_client

    response = client.post(
        "/auth/login",
        json={"email": "student@example.com", "password": "secure-password"},
    )

    assert response.status_code == 200
    assert response.json()["access_token"] == "access-token"
    assert requests[-1].url.path.endswith("/token")
    assert requests[-1].url.params["grant_type"] == "password"


def test_logout_requires_and_revokes_valid_token(
    api_client: tuple[TestClient, list[httpx.Request]],
) -> None:
    client, requests = api_client

    response = client.post(
        "/auth/logout",
        headers={"Authorization": "Bearer access-token"},
    )

    assert response.status_code == 200
    assert response.json() == {"message": "Logged out"}
    assert requests[-1].url.path.endswith("/logout")
    assert requests[-1].headers["authorization"] == "Bearer access-token"


def test_guest_sign_in(api_client: tuple[TestClient, list[httpx.Request]]) -> None:
    client, requests = api_client

    response = client.post("/auth/guest")

    assert response.status_code == 200
    assert response.json()["user"]["is_anonymous"] is True
    assert json.loads(requests[-1].content) == {}


def test_get_me_with_valid_token(
    api_client: tuple[TestClient, list[httpx.Request]],
) -> None:
    client, _ = api_client

    response = client.get(
        "/users/me",
        headers={"Authorization": "Bearer access-token"},
    )

    assert response.status_code == 200
    assert response.json() == USER


def test_patch_me_updates_only_authenticated_users_metadata(
    api_client: tuple[TestClient, list[httpx.Request]],
) -> None:
    client, requests = api_client
    metadata = {"display_name": "Updated Student"}

    response = client.patch(
        "/users/me",
        headers={"Authorization": "Bearer access-token"},
        json={"user_metadata": metadata},
    )

    assert response.status_code == 200
    assert response.json()["user_metadata"] == metadata
    assert requests[-1].method == "PUT"
    assert json.loads(requests[-1].content) == {"data": metadata}


def test_protected_endpoints_reject_missing_or_invalid_tokens(
    api_client: tuple[TestClient, list[httpx.Request]],
) -> None:
    client, _ = api_client

    missing_token = client.get("/users/me")
    invalid_token = client.get(
        "/users/me",
        headers={"Authorization": "Bearer invalid-token"},
    )

    assert missing_token.status_code == 401
    assert missing_token.headers["www-authenticate"] == "Bearer"
    assert invalid_token.status_code == 401
    assert invalid_token.headers["www-authenticate"] == "Bearer"


def test_missing_token_returns_401_even_when_auth_is_unconfigured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        auth,
        "get_settings",
        lambda: Settings(
            _env_file=None,
            supabase_url=None,
            supabase_anon_key=None,
            supabase_publishable_key=None,
        ),
    )

    with TestClient(app) as client:
        response = client.get("/users/me")

    assert response.status_code == 401
