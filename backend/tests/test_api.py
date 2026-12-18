import os

from conftest import PASSWORD, RECIPE, png_bytes


# ---------- auth ----------
def test_reads_are_public_writes_need_login(anon):
    assert anon.get("/api/recipes").status_code == 200
    assert anon.get("/api/categories").status_code == 200
    assert anon.post("/api/recipes", json=RECIPE).status_code == 401
    assert anon.put("/api/recipes/1/favorite", json={"fav": True}).status_code == 401
    assert anon.put("/api/shopping/recipes/1", json={"items": []}).status_code == 401
    assert anon.post("/api/categories", json={"name": "X"}).status_code == 401


def test_login_logout_flow(anon):
    assert anon.get("/api/me").get_json() == {"admin": False}
    assert anon.post("/api/login", json={"password": "nope"}).status_code == 401
    assert anon.post("/api/login", json={}).status_code == 401
    assert anon.post("/api/login", json={"password": PASSWORD}).status_code == 200
    assert anon.get("/api/me").get_json() == {"admin": True}
    anon.post("/api/logout")
    assert anon.get("/api/me").get_json() == {"admin": False}


def test_login_is_throttled(anon):
    for _ in range(5):
        assert anon.post("/api/login", json={"password": "x"}).status_code == 401
    assert anon.post("/api/login", json={"password": PASSWORD}).status_code == 429


def test_forged_cookie_rejected(anon):
    anon.set_cookie("session", "forged")
    assert anon.post("/api/recipes", json=RECIPE).status_code == 401


def test_writes_disabled_without_password(tmp_path):
    from app import create_app
    app = create_app({"TESTING": True, "ADMIN_PASSWORD": "", "DATA_DIR": str(tmp_path),
                      "DB_PATH": str(tmp_path / "x.db"), "UPLOAD_DIR": str(tmp_path / "u")})
    c = app.test_client()
    assert c.post("/api/login", json={"password": ""}).status_code == 503
    assert c.post("/api/recipes", json=RECIPE).status_code == 503


# ---------- recipes ----------
def test_create_and_get_recipe(client, recipe):
    assert recipe["id"] and recipe["cat"] == "doces" and recipe["catName"] == "Doces"
    assert recipe["servesN"] == 10 and recipe["servesUnit"] == "fatias"
    assert recipe["sections"][0]["items"][2] == {"q": 0.5, "t": "xícara de óleo"}
    got = client.get(f"/api/recipes/{recipe['id']}").get_json()
    assert got["steps"] == [{"title": "", "items": RECIPE["steps"]}] and got["nutrition"] is None


def test_list_is_lightweight_and_newest_first(client, recipe):
    client.post("/api/recipes", json={**RECIPE, "name": "Outro"})
    items = client.get("/api/recipes").get_json()
    assert [i["name"] for i in items] == ["Outro", "Bolo de cenoura"]
    assert set(items[0]) == {"id", "name", "cat", "catName", "time", "serves", "fav", "img", "imgDate", "more", "moreDates", "missing"}


def test_search_by_name_and_ingredient_ignores_accents(client, recipe):
    client.post("/api/recipes", json={**RECIPE, "name": "Salmão", "sections": [{"items": ["1 lata de coco"]}]})
    names = lambda q: [r["name"] for r in client.get("/api/recipes", query_string={"q": q}).get_json()]
    assert names("salmao") == ["Salmão"]
    assert names("CENOURA") == ["Bolo de cenoura"]
    assert names("coco") == ["Salmão"]
    assert names("xyz") == []
    assert names("%") == []  # wildcard characters are literal


def test_etag_gives_304(client, recipe):
    first = client.get("/api/recipes")
    again = client.get("/api/recipes", headers={"If-None-Match": first.headers["ETag"]})
    assert again.status_code == 304 and not again.data


def test_etag_gives_304_when_compressed(client, recipe):
    gz = {"Accept-Encoding": "gzip"}
    first = client.get("/api/recipes/%d" % recipe["id"], headers=gz)
    assert first.headers["Content-Encoding"] == "gzip"
    again = client.get("/api/recipes/%d" % recipe["id"], headers={**gz, "If-None-Match": first.headers["ETag"]})
    assert again.status_code == 304


def test_update_recipe(client, recipe):
    r = client.put(f"/api/recipes/{recipe['id']}", json={**RECIPE, "name": "Novo", "category": "Massas"})
    assert r.status_code == 200 and r.get_json()["name"] == "Novo" and r.get_json()["cat"] == "massas"
    assert client.get("/api/recipes", query_string={"q": "novo"}).get_json()[0]["id"] == recipe["id"]


def test_validation_errors(client):
    assert client.post("/api/recipes", json={"category": "Doces"}).status_code == 422
    assert client.post("/api/recipes", json={**RECIPE, "category": "Inexistente"}).status_code == 422
    assert client.post("/api/recipes", data="not json", content_type="text/plain").status_code == 422
    assert client.put("/api/recipes/999", json=RECIPE).status_code == 404
    assert client.get("/api/recipes/999").status_code == 404


def test_delete_recipe_cascades_to_shopping_and_files(client, recipe, app):
    rid = recipe["id"]
    client.post(f"/api/recipes/{rid}/image", data={"image": (png_bytes(), "a.png")})
    client.put(f"/api/shopping/recipes/{rid}", json={"items": [{"qty": "1", "name": "ovo"}]})
    assert client.delete(f"/api/recipes/{rid}").status_code == 204
    assert client.get(f"/api/recipes/{rid}").status_code == 404
    assert client.get("/api/shopping").get_json()["groups"] == []
    assert os.listdir(app.config["UPLOAD_DIR"]) == []


def test_favorite(client, recipe):
    rid = recipe["id"]
    assert client.put(f"/api/recipes/{rid}/favorite", json={"fav": True}).get_json()["fav"] is True
    assert client.get("/api/recipes").get_json()[0]["fav"] is True
    assert client.put(f"/api/recipes/{rid}/favorite", json={"fav": "yes"}).status_code == 422
    assert client.put("/api/recipes/999/favorite", json={"fav": True}).status_code == 404


# ---------- images ----------
def test_image_upload_makes_resized_webp_and_serves_cached(client, recipe, app):
    rid = recipe["id"]
    r = client.post(f"/api/recipes/{rid}/image", data={"image": (png_bytes(), "a.png")})
    assert r.status_code == 200
    body = r.get_json()
    assert body["img"].endswith(".webp") and body["thumb"].endswith("-t.webp")
    from PIL import Image
    full = Image.open(os.path.join(app.config["UPLOAD_DIR"], os.path.basename(body["img"])))
    thumb = Image.open(os.path.join(app.config["UPLOAD_DIR"], os.path.basename(body["thumb"])))
    assert full.size[0] == 1200 and thumb.size[0] == 480
    served = client.get(body["img"])
    assert served.status_code == 200 and "immutable" in served.headers["Cache-Control"]
    assert client.get("/api/recipes").get_json()[0]["img"] == body["thumb"]


def test_image_replace_removes_old_files(client, recipe, app):
    rid = recipe["id"]
    client.post(f"/api/recipes/{rid}/image", data={"image": (png_bytes(), "a.png")})
    client.post(f"/api/recipes/{rid}/image", data={"image": (png_bytes(), "b.png")})
    assert len(os.listdir(app.config["UPLOAD_DIR"])) == 3  # original + 4:3 crop + thumbnail, old set deleted
    assert client.delete(f"/api/recipes/{rid}/image").status_code == 204
    assert os.listdir(app.config["UPLOAD_DIR"]) == []


def test_image_rejects_non_images(client, recipe):
    import io
    rid = recipe["id"]
    bad = client.post(f"/api/recipes/{rid}/image", data={"image": (io.BytesIO(b"<script>"), "x.png")})
    assert bad.status_code == 422
    assert client.post(f"/api/recipes/{rid}/image", data={}).status_code == 422
    assert client.post("/api/recipes/999/image", data={"image": (png_bytes(), "a.png")}).status_code == 404


def test_upload_too_large(client, recipe, app):
    app.config["MAX_CONTENT_LENGTH"] = 1000
    r = client.post(f"/api/recipes/{recipe['id']}/image", data={"image": (png_bytes(), "a.png")})
    assert r.status_code == 413


# ---------- categories ----------
def test_default_categories_and_counts(client, recipe):
    cats = {c["slug"]: c for c in client.get("/api/categories").get_json()}
    assert list(cats) == ["doces", "massas", "carnes", "peixes", "lanches"]
    assert cats["doces"]["count"] == 1 and cats["massas"]["count"] == 0


def test_category_cover_uses_latest_recipe_photo(client, recipe):
    client.post(f"/api/recipes/{recipe['id']}/image", data={"image": (png_bytes(), "a.png")})
    cats = {c["slug"]: c for c in client.get("/api/categories").get_json()}
    assert cats["doces"]["img"].endswith("-t.webp") and cats["massas"]["img"] is None


def test_create_category(client):
    r = client.post("/api/categories", json={"name": "Saladas"})
    assert r.status_code == 201 and r.get_json()["slug"] == "saladas"
    assert client.post("/api/categories", json={"name": "saladas"}).status_code == 409
    assert client.post("/api/categories", json={"name": "  "}).status_code == 422
    assert client.post("/api/recipes", json={**RECIPE, "category": "Saladas"}).status_code == 201


def _cat_id(client, slug):
    return next(c["id"] for c in client.get("/api/categories").get_json() if c["slug"] == slug)


def test_rename_category_updates_slug_and_recipes(client, recipe):
    cid = _cat_id(client, "doces")
    r = client.put(f"/api/categories/{cid}", json={"name": "Sobremesas Doces"})
    assert r.status_code == 200 and r.get_json() == {"id": cid, "slug": "sobremesas-doces", "name": "Sobremesas Doces"}
    assert client.get(f"/api/recipes/{recipe['id']}").get_json()["catName"] == "Sobremesas Doces"
    assert [c["name"] for c in client.get("/api/categories").get_json()][0] == "Sobremesas Doces"
    # the recipe form sends the category slug, so saving the recipe again keeps working
    assert client.put(f"/api/recipes/{recipe['id']}", json={**RECIPE, "category": "sobremesas-doces"}).status_code == 200


def test_rename_category_validation(client, anon):
    cid = _cat_id(client, "doces")
    assert client.put(f"/api/categories/{cid}", json={"name": "Massas"}).status_code == 409  # taken by another category
    assert client.put(f"/api/categories/{cid}", json={"name": "   "}).status_code == 422
    assert client.put(f"/api/categories/{cid}", json={"name": "x" * 41}).status_code == 422
    assert client.put("/api/categories/999", json={"name": "Nova"}).status_code == 404
    assert client.put(f"/api/categories/{cid}", json={"name": "Doces"}).status_code == 200  # same name is fine
    assert anon.put(f"/api/categories/{cid}", json={"name": "Hack"}).status_code == 401


def test_delete_category_only_when_empty(client, anon, recipe):
    doces = _cat_id(client, "doces")
    assert client.delete(f"/api/categories/{doces}").status_code == 409  # has the recipe
    assert client.get("/api/categories").get_json()[0]["count"] == 1
    lanches = _cat_id(client, "lanches")
    assert anon.delete(f"/api/categories/{lanches}").status_code == 401
    assert client.delete(f"/api/categories/{lanches}").status_code == 204
    assert "lanches" not in [c["slug"] for c in client.get("/api/categories").get_json()]
    assert client.delete(f"/api/categories/{lanches}").status_code == 404
    # once its recipes are gone, the category can be deleted
    client.delete(f"/api/recipes/{recipe['id']}")
    assert client.delete(f"/api/categories/{doces}").status_code == 204


def test_the_last_category_cannot_be_deleted(client):
    for c in client.get("/api/categories").get_json()[:-1]:
        assert client.delete(f"/api/categories/{c['id']}").status_code == 204
    last = client.get("/api/categories").get_json()
    assert len(last) == 1
    r = client.delete(f"/api/categories/{last[0]['id']}")
    assert r.status_code == 409 and "at least one" in r.get_json()["error"]


# ---------- shopping ----------
def test_shopping_flow(client, recipe):
    rid = recipe["id"]
    items = [{"qty": "1", "name": "xícara de leite"}, {"qty": "300", "name": "g de frutas"}]
    assert client.put(f"/api/shopping/recipes/{rid}", json={"items": items}).get_json() == {"count": 2}
    client.put(f"/api/shopping/recipes/{rid}", json={"items": items})  # idempotent

    groups = client.get("/api/shopping").get_json()["groups"]
    assert [g["title"] for g in groups] == ["Bolo de cenoura"]
    assert len(groups[0]["items"]) == 2

    iid = groups[0]["items"][0]["id"]
    assert client.patch(f"/api/shopping/items/{iid}", json={"bought": True}).status_code == 200
    assert client.get("/api/shopping").get_json()["groups"][0]["items"][0]["bought"] is True
    assert client.patch(f"/api/shopping/items/{iid}", json={"bought": 1}).status_code == 422
    assert client.patch("/api/shopping/items/9999", json={"bought": True}).status_code == 404

    assert client.delete(f"/api/shopping/recipes/{rid}").status_code == 204
    assert client.get("/api/shopping").get_json()["groups"] == []


def test_shopping_validation(client, recipe):
    assert client.put(f"/api/shopping/recipes/{recipe['id']}", json={"items": [{"qty": "1"}]}).status_code == 422
    assert client.put(f"/api/shopping/recipes/{recipe['id']}", json={"items": "x"}).status_code == 422
    assert client.put("/api/shopping/recipes/999", json={"items": []}).status_code == 404


def test_only_recipe_items_can_be_on_the_list(client, recipe):
    # there is no endpoint for free-form items any more
    assert client.post("/api/shopping/items", json={"name": "papel toalha"}).status_code in (404, 405)
    assert client.delete("/api/shopping/items/1").status_code in (404, 405)


# ---------- static / SPA ----------
def test_spa_fallback_and_unknown_api(app, anon):
    dist = app.config["STATIC_DIR"]
    os.makedirs(os.path.join(dist, "assets"))
    open(os.path.join(dist, "index.html"), "w").write("<html>spa</html>")
    open(os.path.join(dist, "assets", "app-abc.js"), "w").write("x")
    r = anon.get("/receitas/1")
    assert r.status_code == 200 and b"spa" in r.data and r.headers["Cache-Control"] == "no-cache"
    assert "immutable" in anon.get("/assets/app-abc.js").headers["Cache-Control"]
    assert anon.get("/api/nope").status_code == 404
    assert anon.get("/api/nope").is_json


def test_frontend_not_built(anon):
    assert anon.get("/").status_code == 404


def test_health_is_public_and_cheap(anon):
    assert anon.get("/api/health").get_json() == {"ok": True}


def test_stray_whitespace_in_the_password_is_ignored(anon, app):
    assert anon.post("/api/login", json={"password": f"  {PASSWORD}\n"}).status_code == 200


def test_env_password_with_trailing_newline_still_works(tmp_path, monkeypatch):
    from app import create_app
    monkeypatch.setenv("ADMIN_PASSWORD", "abc123\n")
    app = create_app({"TESTING": True, "DATA_DIR": str(tmp_path), "DB_PATH": str(tmp_path / "e.db"),
                      "UPLOAD_DIR": str(tmp_path / "u")})
    assert app.test_client().post("/api/login", json={"password": "abc123"}).status_code == 200


def test_creation_date_is_stored_and_survives_edits(client, recipe, app):
    from app.db import get_db

    def created():
        with app.app_context():
            return get_db().execute("SELECT created_at FROM recipes WHERE id = ?", (recipe["id"],)).fetchone()["created_at"]

    first = created()
    assert first  # filled by the database on insert
    client.put(f"/api/recipes/{recipe['id']}", json={**RECIPE, "name": "Editada"})
    assert created() == first  # editing never rewrites the creation date


def test_service_worker_and_manifest_are_never_cached(app, anon):
    dist = app.config["STATIC_DIR"]
    os.makedirs(dist)
    for name in ("index.html", "sw.js", "manifest.webmanifest"):
        open(os.path.join(dist, name), "w").write("x")
    assert anon.get("/sw.js").headers["Cache-Control"] == "no-cache"
    assert anon.get("/manifest.webmanifest").headers["Cache-Control"] == "no-cache"


def test_ingredient_links_to_an_existing_recipe_only(client, recipe):
    def body(rid):
        return {**RECIPE, "name": "Pizza", "sections": [{"title": "", "items": [{"line": "1 massa", "rid": rid}]}]}
    ok = client.post("/api/recipes", json=body(recipe["id"]))
    assert ok.status_code == 201 and ok.get_json()["sections"][0]["items"] == [{"q": 1, "t": "massa", "rid": recipe["id"]}]
    assert client.post("/api/recipes", json=body(9999)).status_code == 422
    own = ok.get_json()["id"]
    assert client.put(f"/api/recipes/{own}", json=body(own)).status_code == 422  # not to itself


def test_list_says_what_each_recipe_still_lacks(client, recipe):
    client.post("/api/recipes", json={**RECIPE, "name": "Sem passos", "steps": []})
    client.post("/api/recipes", json={**RECIPE, "name": "Sem ingredientes", "sections": [{"title": "x", "items": []}]})
    client.post("/api/recipes", json={"name": "Vazia", "category": "Doces", "serves": "1 porção"})
    missing = {r["name"]: r["missing"] for r in client.get("/api/recipes").get_json()}
    assert missing == {"Bolo de cenoura": [], "Sem passos": ["passos"], "Sem ingredientes": ["ingredientes"],
                       "Vazia": ["ingredientes", "passos"]}


# ---------- visitors only see finished recipes ----------
def test_visitors_do_not_see_recipes_without_photo_or_unfinished(client, anon):
    done = client.post("/api/recipes", json={**RECIPE, "name": "Pronta"}).get_json()
    client.post(f"/api/recipes/{done['id']}/image", data={"image": (png_bytes(), "a.png")})
    no_photo = client.post("/api/recipes", json={**RECIPE, "name": "Sem foto"}).get_json()
    no_steps = client.post("/api/recipes", json={**RECIPE, "name": "Sem passos", "steps": []}).get_json()
    client.post(f"/api/recipes/{no_steps['id']}/image", data={"image": (png_bytes(), "a.png")})

    names = lambda c: {r["name"] for r in c.get("/api/recipes").get_json()}
    assert names(anon) == {"Pronta"}
    assert names(client) == {"Pronta", "Sem foto", "Sem passos"}

    assert anon.get(f"/api/recipes/{done['id']}").status_code == 200
    assert anon.get(f"/api/recipes/{no_photo['id']}").status_code == 404
    assert anon.get(f"/api/recipes/{no_steps['id']}").status_code == 404
    assert client.get(f"/api/recipes/{no_photo['id']}").status_code == 200

    count = lambda c: {x["slug"]: x for x in c.get("/api/categories").get_json()}["doces"]
    assert count(anon)["count"] == 1 and count(client)["count"] == 3
    # the cover must come from a recipe the visitor can open, not the newer unfinished one
    assert count(anon)["img"] != count(client)["img"]
