"""Supabase Storage mode: photos go to a remote bucket instead of the local disk."""
import os

import pytest

from app import create_app, storage
from conftest import PASSWORD, RECIPE, png_bytes


class FakeBucket:
    def __init__(self):
        self.files = {}
        self.fail = False

    def call(self, method, path, body, headers):
        if self.fail:
            raise storage.StorageError("storage returned 500")
        if method == "POST":
            self.files[path.rsplit("/", 1)[1]] = (body, headers)
        elif method == "DELETE":
            import json
            for n in json.loads(body)["prefixes"]:
                self.files.pop(n, None)


@pytest.fixture
def bucket(monkeypatch):
    b = FakeBucket()
    monkeypatch.setattr(storage.SupabaseStorage, "_call", lambda self, m, p, body, h: b.call(m, p, body, h))
    return b


@pytest.fixture(autouse=True)
def readable(monkeypatch, bucket):
    """Reading a file back (needed to re-crop the stored original) comes from the fake bucket."""
    monkeypatch.setattr(storage.SupabaseStorage, "read", lambda self, name: bucket.files[name][0])


@pytest.fixture
def remote(tmp_path, bucket):
    app = create_app({
        "TESTING": True, "ADMIN_PASSWORD": PASSWORD, "SECRET_KEY": "t", "DATA_DIR": str(tmp_path),
        "DB_PATH": str(tmp_path / "r.db"), "UPLOAD_DIR": str(tmp_path / "u"), "STATIC_DIR": str(tmp_path / "d"),
        "SUPABASE_URL": "https://proj.supabase.co/", "SUPABASE_SERVICE_KEY": "sb_secret_x", "SUPABASE_BUCKET": "recipes",
    })
    c = app.test_client()
    c.post("/api/login", json={"password": PASSWORD})
    return c


def test_upload_goes_to_the_bucket_and_urls_are_public(remote, bucket):
    rid = remote.post("/api/recipes", json=RECIPE).get_json()["id"]
    body = remote.post(f"/api/recipes/{rid}/image", data={"image": (png_bytes(), "a.png")}).get_json()
    assert body["img"].startswith("https://proj.supabase.co/storage/v1/object/public/recipes/")
    assert body["thumb"].endswith("-t.webp")
    assert len(bucket.files) == 3
    assert all(h["Content-Type"] == "image/webp" for _, h in bucket.files.values())
    assert remote.get("/api/recipes").get_json()[0]["img"] == body["thumb"]
    assert remote.get("/uploads/x.webp").status_code == 404  # no local serving in this mode


def test_replace_and_delete_clean_the_bucket(remote, bucket):
    rid = remote.post("/api/recipes", json=RECIPE).get_json()["id"]
    for _ in range(2):
        remote.post(f"/api/recipes/{rid}/image", data={"image": (png_bytes(), "a.png")})
    assert len(bucket.files) == 3
    remote.delete(f"/api/recipes/{rid}")
    assert bucket.files == {}


def test_storage_outage_gives_502_and_never_blocks_deleting(remote, bucket):
    rid = remote.post("/api/recipes", json=RECIPE).get_json()["id"]
    remote.post(f"/api/recipes/{rid}/image", data={"image": (png_bytes(), "a.png")})
    bucket.fail = True
    assert remote.post(f"/api/recipes/{rid}/image", data={"image": (png_bytes(), "b.png")}).status_code == 502
    assert remote.delete(f"/api/recipes/{rid}").status_code == 204  # photo cleanup is best effort


def test_secret_key_formats():
    new = storage.SupabaseStorage("https://x.supabase.co", "sb_secret_abc", "recipes")._headers({})
    old = storage.SupabaseStorage("https://x.supabase.co", "eyJhbGciOi", "recipes")._headers({})
    assert "Authorization" not in new and new["apikey"] == "sb_secret_abc"
    assert old["Authorization"] == "Bearer eyJhbGciOi"


def test_recrop_reads_the_original_back_from_the_bucket(remote, bucket):
    rid = remote.post("/api/recipes", json=RECIPE).get_json()["id"]
    first = remote.post(f"/api/recipes/{rid}/image", data={"image": (png_bytes(), "a.png")}).get_json()
    assert len(bucket.files) == 3
    r = remote.put(f"/api/recipes/{rid}/image/crop", json={"x": 0, "y": 0, "w": 0.5})
    assert r.status_code == 200
    body = r.get_json()
    assert body["img"] != first["img"] and body["imgOriginal"] == first["imgOriginal"]
    assert len(bucket.files) == 3  # old crop deleted, original kept, new crop added
    assert any(n.endswith("-o.webp") for n in bucket.files)
