import json
import pytest
from metilda import app


@pytest.fixture
def build_dir(tmp_path):
    build = tmp_path / "build"
    build.mkdir()

    (build / "index.html").write_text(
        "<html><body>Test React App</body></html>",
        encoding="utf-8",
    )

    (build / "manifest.json").write_text(
        json.dumps({"name": "metilda"}),
        encoding="utf-8",
    )

    (build / "favicon.ico").write_bytes(
        b"\x00\x00\x01\x00"
    )

    return build


@pytest.fixture
def client(build_dir, monkeypatch):
    monkeypatch.setitem(app.config, "TESTING", True)
    monkeypatch.setitem(
        app.config, "REACT_BUILD_DIR", str(build_dir)
    )

    with app.test_client() as test_client:
        yield test_client


def test_manifest_is_served_as_json(client):
    response = client.get("/manifest.json")

    assert response.status_code == 200
    assert response.mimetype == "application/json"
    assert response.json["name"] == "metilda"


def test_favicon_is_served_as_icon(client):
    response = client.get("/favicon.ico")

    assert response.status_code == 200
    assert response.mimetype in ("image/x-icon", "image/vnd.microsoft.icon")
    assert response.data.startswith(b"\x00\x00\x01\x00")


def test_homepage_still_returns_html(client):
    response = client.get("/")

    assert response.status_code == 200
    assert response.mimetype == "text/html"


def test_react_route_still_returns_html(client):
    response = client.get("/learn")

    assert response.status_code == 200
    assert response.mimetype == "text/html"

def test_missing_static_file_returns_404(client):
    response = client.get("/missing-file.js")

    assert response.status_code == 404

def test_react_route_with_period_returns_html(client):
    response = client.get("/profile/jane.doe")

    assert response.status_code == 200
    assert response.mimetype == "text/html"


@pytest.mark.parametrize("path", [
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/%2e%2e%2fsecret.txt",
])
def test_path_traversal_cannot_read_outside_file(
    client, build_dir, path
):
    secret = b"PRIVATE_TEST_FILE_CONTENT"

    outside_file = build_dir.parent / "secret.txt"
    outside_file.write_bytes(secret)

    response = client.get(path)

    assert response.status_code == 404
    assert secret not in response.data
