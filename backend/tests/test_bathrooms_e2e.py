import os
import socket
import subprocess
import sys
import time

import httpx
import pytest

STARTUP_TIMEOUT_SECONDS = 30


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture(scope="module")
def base_url():
    port = _free_port()
    url = f"http://127.0.0.1:{port}"
    server = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        env=os.environ.copy(),
    )
    try:
        deadline = time.monotonic() + STARTUP_TIMEOUT_SECONDS
        while True:
            if server.poll() is not None:
                pytest.fail(f"uvicorn exited early with code {server.returncode}")
            try:
                if httpx.get(f"{url}/openapi.json", timeout=1).status_code == 200:
                    break
            except httpx.TransportError:
                pass
            if time.monotonic() > deadline:
                pytest.fail(
                    f"uvicorn not ready at {url} after {STARTUP_TIMEOUT_SECONDS}s"
                )
            time.sleep(0.2)
        yield url
    finally:
        server.terminate()
        try:
            server.wait(timeout=10)
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait()


def test_list_bathrooms_returns_all(base_url):
    response = httpx.get(f"{base_url}/bathrooms")
    assert response.status_code == 200
    bathrooms = response.json()
    assert len(bathrooms) == 8
    for bathroom in bathrooms:
        assert "is_accessible" in bathroom
        assert "is_gender_neutral" in bathroom


def test_filter_by_building_id_and_floor(base_url):
    response = httpx.get(
        f"{base_url}/bathrooms", params={"building_id": 1, "floor": 1}
    )
    assert response.status_code == 200
    assert [b["bathroom_id"] for b in response.json()] == [2, 8]


def test_get_bathroom(base_url):
    response = httpx.get(f"{base_url}/bathrooms/7")
    assert response.status_code == 200
    assert response.json()["name"] == "ISEC Third Floor Restroom"


def test_get_bathroom_not_found(base_url):
    response = httpx.get(f"{base_url}/bathrooms/999")
    assert response.status_code == 404
    assert response.json() == {"detail": "Bathroom not found"}


def test_openapi_lists_bathroom_routes(base_url):
    paths = httpx.get(f"{base_url}/openapi.json").json()["paths"]
    assert "/bathrooms" in paths
    assert "/bathrooms/{bathroom_id}" in paths


def test_docs_page_loads(base_url):
    assert httpx.get(f"{base_url}/docs").status_code == 200
