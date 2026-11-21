import io
import os

import pytest
from PIL import Image

from app import create_app, auth

PASSWORD = "s3cret"

RECIPE = {
    "name": "Bolo de cenoura",
    "category": "Doces",
    "time": "1h",
    "serves": "10 fatias",
    "sections": [
        {"title": "Massa", "items": ["3 cenouras", "2 xícaras de farinha", "1/2 xícara de óleo"]},
        {"title": "Cobertura", "items": ["300 g de chocolate"]},
    ],
    "steps": ["Bata tudo.", "Asse por 40 minutos."],
}


# Run the whole suite against Postgres too:  TEST_DATABASE_URL=postgresql://... pytest
PG_URL = os.environ.get("TEST_DATABASE_URL")


def _reset_postgres():
    import psycopg
    with psycopg.connect(PG_URL, autocommit=True) as conn:
        conn.execute("DROP TABLE IF EXISTS shopping, recipe_photos, recipes, categories CASCADE")


@pytest.fixture
def app(tmp_path):
    auth._failures.clear()
    extra = {}
    if PG_URL:
        _reset_postgres()
        extra["DATABASE_URL"] = PG_URL
    return create_app({
        **extra,
        "TESTING": True,
        "ADMIN_PASSWORD": PASSWORD,
        "SECRET_KEY": "test",
        "COMPRESS_MIN_SIZE": 0,
        "DATA_DIR": str(tmp_path),
        "DB_PATH": str(tmp_path / "t.db"),
        "UPLOAD_DIR": str(tmp_path / "uploads"),
        "STATIC_DIR": str(tmp_path / "dist"),
    })


@pytest.fixture
def anon(app):
    return app.test_client()


@pytest.fixture
def client(app):
    c = app.test_client()
    assert c.post("/api/login", json={"password": PASSWORD}).status_code == 200
    return c


@pytest.fixture
def recipe(client):
    return client.post("/api/recipes", json=RECIPE).get_json()


def png_bytes(size=(1600, 1200), color=(200, 30, 30)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "PNG")
    buf.seek(0)
    return buf
