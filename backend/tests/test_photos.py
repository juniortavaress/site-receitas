"""The whole picture and the chosen crop are stored, so the crop can be adjusted later."""
import io
import json
import os
import sqlite3

from PIL import Image, ImageDraw

from app import create_app, images
from conftest import PASSWORD, RECIPE


def scene(size=(1800, 700), block=(1300, 100, 1700, 600)):
    """Grey picture with one colourful striped block."""
    img = Image.new("RGB", size, (150, 150, 150))
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = block
    for i, x in enumerate(range(x0, x1, 12)):
        d.rectangle([x, y0, x + 6, y1], fill=(220, 40, 30) if i % 2 else (250, 190, 20))
    return img


def jpeg(img):
    buf = io.BytesIO()
    img.save(buf, "JPEG")
    buf.seek(0)
    return buf


def saturated(img):
    return sum(1 for p in img.convert("HSV").getdata() if p[1] > 120)


def files(app):
    return sorted(os.listdir(app.config["UPLOAD_DIR"]))


def opened(app, url):
    return Image.open(os.path.join(app.config["UPLOAD_DIR"], os.path.basename(url)))


def upload(client, rid, img=None, crop=None):
    data = {"image": (jpeg(img or scene()), "p.jpg")}
    if crop is not None:
        data["crop"] = json.dumps(crop)
    return client.post(f"/api/recipes/{rid}/image", data=data)


def test_upload_keeps_the_whole_picture_and_reports_the_crop(client, recipe, app):
    body = upload(client, recipe["id"]).get_json()
    original = opened(app, body["imgOriginal"])
    assert original.size == (1800, 700)  # nothing cut away
    assert abs(opened(app, body["img"]).size[0] / opened(app, body["img"]).size[1] - 4 / 3) < 0.01
    assert opened(app, body["thumb"]).size == (480, 360)
    assert set(body["crop"]) == {"x", "y", "w"} and 0 <= body["crop"]["x"] <= 1
    detail = client.get(f"/api/recipes/{recipe['id']}").get_json()
    assert detail["imgOriginal"] == body["imgOriginal"] and detail["crop"] == body["crop"]
    assert len(files(app)) == 3


def test_large_pictures_are_stored_at_most_2400px(client, recipe, app):
    body = upload(client, recipe["id"], Image.new("RGB", (4000, 3000), (120, 90, 60))).get_json()
    assert max(opened(app, body["imgOriginal"]).size) == 2400


def test_the_chosen_crop_is_used(client, recipe, app):
    # the colourful block sits on the right; ask for the LEFT part and it must not be in the result
    left = upload(client, recipe["id"], crop={"x": 0, "y": 0, "w": 0.4}).get_json()
    assert saturated(opened(app, left["img"])) == 0
    assert left["crop"]["x"] == 0
    right = upload(client, recipe["id"], crop={"x": 0.6, "y": 0, "w": 0.4}).get_json()
    assert saturated(opened(app, right["img"])) > 1000
    assert abs(right["crop"]["x"] - 0.6) < 0.01


def test_crop_sticking_out_is_pulled_back_inside(client, recipe):
    body = upload(client, recipe["id"], crop={"x": 0.95, "y": 0.9, "w": 0.5}).get_json()
    c = body["crop"]
    assert c["x"] + c["w"] <= 1.0001 and c["y"] >= 0


def test_invalid_crops_are_rejected_without_storing_anything(client, recipe, app):
    for bad in ({"x": -1, "y": 0, "w": 0.5}, {"x": 0, "y": 0, "w": 0}, {"x": 0, "y": 0, "w": 2}, {"x": "a", "y": 0, "w": 1}):
        assert upload(client, recipe["id"], crop=bad).status_code == 422
    assert client.post(f"/api/recipes/{recipe['id']}/image",
                       data={"image": (jpeg(scene()), "p.jpg"), "crop": "not json"}).status_code == 422
    assert files(app) == []


def test_adjusting_the_crop_reuses_the_stored_original(client, recipe, app):
    first = upload(client, recipe["id"], crop={"x": 0, "y": 0, "w": 0.4}).get_json()
    before = set(files(app))
    r = client.put(f"/api/recipes/{recipe['id']}/image/crop", json={"x": 0.6, "y": 0, "w": 0.4})
    assert r.status_code == 200
    body = r.get_json()
    assert saturated(opened(app, body["img"])) > 1000  # now shows the block
    assert body["img"] != first["img"]  # new name: browsers must not keep the old cached crop
    assert body["imgOriginal"] == first["imgOriginal"]
    after = set(files(app))
    assert len(after) == 3
    assert os.path.basename(first["imgOriginal"]) in after  # the original is kept
    assert os.path.basename(first["img"]) not in after  # old crop files are gone
    assert opened(app, body["thumb"]).size == (480, 360)
    assert client.get(f"/api/recipes/{recipe['id']}").get_json()["crop"] == body["crop"]
    assert before != after


def test_adjusting_the_crop_validates_and_requires_login(client, anon, recipe):
    rid = recipe["id"]
    assert client.put(f"/api/recipes/{rid}/image/crop", json={"x": 0, "y": 0, "w": 0.5}).status_code == 409  # no photo at all
    upload(client, rid)
    assert client.put(f"/api/recipes/{rid}/image/crop", json={"x": 0, "y": 0, "w": 9}).status_code == 422
    assert client.put(f"/api/recipes/{rid}/image/crop", json={}).status_code == 422
    assert client.put("/api/recipes/999/image/crop", json={"x": 0, "y": 0, "w": 0.5}).status_code == 404
    assert anon.put(f"/api/recipes/{rid}/image/crop", json={"x": 0, "y": 0, "w": 0.5}).status_code == 401


def make_legacy(app, rid):
    """Simulate a photo saved before originals were kept: only the cropped files exist."""
    from app.db import get_db
    with app.app_context():
        db = get_db()
        token = db.execute("SELECT image FROM recipes WHERE id = ?", (rid,)).fetchone()["image"]
        with db:
            db.execute("UPDATE recipes SET image_orig = NULL, image_crop = NULL WHERE id = ?", (rid,))
    os.remove(os.path.join(app.config["UPLOAD_DIR"], f"{token}-o.webp"))
    return token


def test_older_photos_are_shown_normally(client, recipe, app):
    upload(client, recipe["id"])
    make_legacy(app, recipe["id"])
    detail = client.get(f"/api/recipes/{recipe['id']}").get_json()
    assert detail["img"] and detail["imgOriginal"] is None and detail["crop"] is None


def test_older_photos_can_still_be_adjusted_using_their_current_picture(client, recipe, app):
    upload(client, recipe["id"], scene((1600, 1200), (100, 100, 500, 500)))
    old = make_legacy(app, recipe["id"])
    r = client.put(f"/api/recipes/{recipe['id']}/image/crop", json={"x": 0.2, "y": 0.2, "w": 0.5})
    assert r.status_code == 200
    body = r.get_json()
    assert body["imgOriginal"] and body["crop"]["w"] == 0.5
    assert body["img"] != f"/uploads/{old}.webp"  # new name for the new crop
    detail = client.get(f"/api/recipes/{recipe['id']}").get_json()
    assert detail["imgOriginal"] == body["imgOriginal"]  # from now on it behaves like any other photo
    assert opened(app, body["imgOriginal"]).size[0] > 0 and len(files(app)) == 3
    # and it can be adjusted again
    assert client.put(f"/api/recipes/{recipe['id']}/image/crop", json={"x": 0, "y": 0, "w": 1}).status_code == 200


def test_adjusting_an_older_photo_whose_file_is_gone_reports_the_problem(client, recipe, app):
    upload(client, recipe["id"])
    token = make_legacy(app, recipe["id"])
    os.remove(os.path.join(app.config["UPLOAD_DIR"], f"{token}.webp"))
    assert client.put(f"/api/recipes/{recipe['id']}/image/crop", json={"x": 0, "y": 0, "w": 0.5}).status_code == 502


def test_replacing_and_deleting_clean_every_file(client, recipe, app):
    rid = recipe["id"]
    upload(client, rid)
    upload(client, rid)  # replaces: old three files removed
    assert len(files(app)) == 3
    assert client.delete(f"/api/recipes/{rid}/image").status_code == 204
    assert files(app) == []
    detail = client.get(f"/api/recipes/{rid}").get_json()
    assert detail["img"] is None and detail["imgOriginal"] is None and detail["crop"] is None
    upload(client, rid)
    client.delete(f"/api/recipes/{rid}")
    assert files(app) == []


def test_old_databases_get_the_new_columns(tmp_path):
    db_path = str(tmp_path / "old.db")
    conn = sqlite3.connect(db_path)
    conn.executescript("""
        CREATE TABLE categories (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE);
        CREATE TABLE recipes (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category_id INTEGER NOT NULL,
          time TEXT NOT NULL DEFAULT '', serves_n INTEGER NOT NULL DEFAULT 1, serves_unit TEXT NOT NULL DEFAULT 'porção',
          difficulty TEXT NOT NULL DEFAULT 'Fácil', image TEXT, fav INTEGER NOT NULL DEFAULT 0,
          sections TEXT NOT NULL DEFAULT '[]', steps TEXT NOT NULL DEFAULT '[]', nutrition TEXT,
          search TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE shopping (id INTEGER PRIMARY KEY, recipe_id INTEGER, qty TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
          bought INTEGER NOT NULL DEFAULT 0);
        INSERT INTO categories (slug, name) VALUES ('doces', 'Doces');
        INSERT INTO recipes (name, category_id, image) VALUES ('Antiga', 1, 'abc');
    """)
    conn.commit()
    conn.close()
    app = create_app({"TESTING": True, "ADMIN_PASSWORD": PASSWORD, "DATA_DIR": str(tmp_path), "DB_PATH": db_path,
                      "UPLOAD_DIR": str(tmp_path / "u"), "DATABASE_URL": ""})
    r = app.test_client().get("/api/recipes/1").get_json()
    assert r["name"] == "Antiga" and r["imgOriginal"] is None and r["crop"] is None
    create_app({"TESTING": True, "ADMIN_PASSWORD": PASSWORD, "DATA_DIR": str(tmp_path), "DB_PATH": db_path,
                "UPLOAD_DIR": str(tmp_path / "u"), "DATABASE_URL": ""})  # a second boot must not fail


def test_crop_helpers_are_consistent():
    img = Image.new("RGB", (2000, 1000))
    box = images.box_from_crop(img, {"x": 0.25, "y": 0.1, "w": 0.5})
    assert box[2] - box[0] == 1000 and abs((box[2] - box[0]) / (box[3] - box[1]) - 4 / 3) < 0.01
    assert images.normalize(box, img.size) == {"x": 0.25, "y": 0.1, "w": 0.5}
    assert images.parse_crop(None) is None and images.parse_crop("") is None
