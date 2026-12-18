import datetime
import json

from flask import Blueprint, jsonify, request

from . import images
from .auth import admin_required, is_admin
from .db import get_db
from .http import json_etag
from .storage import StorageError
from .parsing import ValidationError, build_search, clean_recipe, normalize, slugify, step_sections

bp = Blueprint("recipes", __name__)

LIST_SQL = """
SELECT r.id, r.name, r.time, r.serves_n, r.serves_unit, r.fav, r.image, r.image_orig, r.image_crop, r.image_date,
       r.difficulty, r.sections, r.steps, r.nutrition,
       c.slug AS cat, c.name AS cat_name
FROM recipes r JOIN categories c ON c.id = r.category_id
"""
SUMMARY_SQL = """
SELECT r.id, r.name, r.time, r.serves_n, r.serves_unit, r.fav, r.image, r.image_date, r.sections, r.steps,
       c.slug AS cat, c.name AS cat_name
FROM recipes r JOIN categories c ON c.id = r.category_id
"""


def _date_out(value):
    """A DATE column as 'YYYY-MM-DD' (Postgres returns a date, SQLite the text it was given) or None."""
    return str(value)[:10] if value else None


def _today() -> str:
    return datetime.date.today().isoformat()


def _date_in(raw):
    """Validate an optional 'YYYY-MM-DD' sent by the client. None/'' = no date."""
    if raw in (None, ""):
        return None
    if not isinstance(raw, str) or len(raw) != 10:
        raise ValidationError("invalid date")
    try:
        return datetime.date.fromisoformat(raw).isoformat()
    except ValueError:
        raise ValidationError("invalid date")


def _missing(row) -> list:
    """What the recipe still lacks: 'ingredientes' and/or 'passos' (the page shows it to the signed-in owner only)."""
    out = []
    try:
        if not any(s.get("items") for s in json.loads(row["sections"])):
            out.append("ingredientes")
        if not any(s["items"] for s in step_sections(json.loads(row["steps"]))):
            out.append("passos")
    except (ValueError, TypeError, ValidationError):
        pass
    return out


def hidden(row) -> bool:
    """Visitors only see finished recipes: a cover photo, ingredients and steps. The owner sees everything."""
    return not row["image"] or bool(_missing(row))


def _summary(row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "cat": row["cat"],
        "catName": row["cat_name"],
        "time": row["time"],
        "serves": f"{row['serves_n']} {row['serves_unit']}",
        "fav": bool(row["fav"]),
        "img": images.url(row["image"], thumb=True),
        "imgDate": _date_out(row["image_date"]),
    }


MAX_EXTRA_PHOTOS = 10


def _extra_photos(rid: int) -> list:
    rows = get_db().execute(
        "SELECT id, image, image_orig, image_crop, photo_date FROM recipe_photos WHERE recipe_id = ? ORDER BY id", (rid,)).fetchall()
    return [{"id": r["id"], "date": _date_out(r["photo_date"]), "token": r["image"], "img": images.url(r["image"]), "thumb": images.url(r["image"], thumb=True),
             "imgOriginal": images.original_url(r["image_orig"]),
             "crop": json.loads(r["image_crop"]) if r["image_crop"] else None} for r in rows]


def _detail(row) -> dict:
    out = _summary(row)
    out.update(
        img=images.url(row["image"]),
        imgToken=row["image"],
        imgOriginal=images.original_url(row["image_orig"]),
        crop=json.loads(row["image_crop"]) if row["image_crop"] else None,
        servesN=row["serves_n"],
        servesUnit=row["serves_unit"],
        difficulty=row["difficulty"],
        sections=json.loads(row["sections"]),
        steps=step_sections(json.loads(row["steps"])),  # older rows hold a flat list
        nutrition=json.loads(row["nutrition"]) if row["nutrition"] else None,
        photos=_extra_photos(row["id"]),  # more pictures after the cover, in the order they were added
    )
    return out


def _fetch(rid: int):
    return get_db().execute(LIST_SQL + " WHERE r.id = ?", (rid,)).fetchone()


def _category_id(name: str):
    row = get_db().execute("SELECT id FROM categories WHERE slug = ?", (slugify(name),)).fetchone()
    if not row:
        raise ValidationError("unknown category")
    return row["id"]


def _error(msg: str, status: int = 422):
    return jsonify(error=msg), status


@bp.get("/api/recipes")
def list_recipes():
    sql, args = SUMMARY_SQL, []
    q = normalize(request.args.get("q", ""))
    if q:
        sql += " WHERE r.search LIKE ? ESCAPE '\\'"
        args.append("%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%")
    # Photo date, newest first. Recipes without a photo come last, newest recipe first.
    rows = get_db().execute(
        sql + " ORDER BY (r.image IS NULL), (r.image_date IS NULL), r.image_date DESC, r.id DESC", args).fetchall()
    if not is_admin():
        rows = [r for r in rows if not hidden(r)]
    more: dict = {}
    for p in get_db().execute("SELECT recipe_id, image, photo_date FROM recipe_photos ORDER BY id").fetchall():
        more.setdefault(p["recipe_id"], []).append((images.url(p["image"], thumb=True), _date_out(p["photo_date"])))
    return json_etag([{**_summary(r), "missing": _missing(r), "more": [m[0] for m in more.get(r["id"], [])],
                       "moreDates": [m[1] for m in more.get(r["id"], [])]} for r in rows])


@bp.get("/api/recipes/<int:rid>")
def get_recipe(rid):
    row = _fetch(rid)
    if not row or (hidden(row) and not is_admin()):
        return _error("not found", 404)
    return json_etag(_detail(row))


def _write(rid, data):
    fields = clean_recipe(data)
    cat_id = _category_id(fields.pop("category"))
    sections = fields["sections"]
    linked = {it["rid"] for s in sections for it in s["items"] if "rid" in it}
    if linked:
        marks = ",".join("?" * len(linked))
        found = {r["id"] for r in get_db().execute(f"SELECT id FROM recipes WHERE id IN ({marks})", tuple(linked)).fetchall()}
        if linked - found or rid in linked:
            raise ValidationError("unknown linked recipe")
    values = (
        fields["name"], cat_id, fields["time"], fields["serves_n"], fields["serves_unit"],
        fields["difficulty"], json.dumps(sections, ensure_ascii=False),
        json.dumps(fields["steps"], ensure_ascii=False),
        json.dumps(fields["nutrition"], ensure_ascii=False) if fields["nutrition"] else None,
        build_search(fields["name"], sections),
    )
    db = get_db()
    with db:
        if rid is None:
            return db.insert(
                "INSERT INTO recipes (name, category_id, time, serves_n, serves_unit, difficulty,"
                " sections, steps, nutrition, search, image_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)", values + (_today(),))
        db.execute(
            "UPDATE recipes SET name=?, category_id=?, time=?, serves_n=?, serves_unit=?,"
            " difficulty=?, sections=?, steps=?, nutrition=?, search=? WHERE id=?", values + (rid,))
        return rid


@bp.post("/api/recipes")
@admin_required
def create_recipe():
    try:
        rid = _write(None, request.get_json(silent=True))
    except ValidationError as e:
        return _error(str(e))
    return jsonify(_detail(_fetch(rid))), 201


@bp.put("/api/recipes/<int:rid>")
@admin_required
def update_recipe(rid):
    if not _fetch(rid):
        return _error("not found", 404)
    try:
        _write(rid, request.get_json(silent=True))
    except ValidationError as e:
        return _error(str(e))
    return jsonify(_detail(_fetch(rid)))


@bp.delete("/api/recipes/<int:rid>")
@admin_required
def delete_recipe(rid):
    row = _fetch(rid)
    if not row:
        return _error("not found", 404)
    db = get_db()
    extras = db.execute("SELECT image, image_orig FROM recipe_photos WHERE recipe_id = ?", (rid,)).fetchall()
    with db:
        db.execute("DELETE FROM recipes WHERE id = ?", (rid,))  # the extra photo rows go with it (ON DELETE CASCADE)
    images.remove(row["image"], row["image_orig"])
    for e in extras:
        images.remove(e["image"], e["image_orig"])
    return "", 204


@bp.put("/api/recipes/<int:rid>/favorite")
@admin_required
def set_favorite(rid):
    fav = (request.get_json(silent=True) or {}).get("fav")
    if not isinstance(fav, bool):
        return _error("fav must be a boolean")
    db = get_db()
    with db:
        cur = db.execute("UPDATE recipes SET fav = ? WHERE id = ?", (int(fav), rid))
    if not cur.rowcount:
        return _error("not found", 404)
    return jsonify(id=rid, fav=fav)


def _photo_payload(token, orig, crop, date=None):
    return dict(img=images.url(token), thumb=images.url(token, thumb=True),
                imgOriginal=images.original_url(orig), crop=crop, date=date)


@bp.post("/api/recipes/<int:rid>/image")
@admin_required
def upload_image(rid):
    """Upload the WHOLE picture (multipart field `image`) and, optionally, the chosen crop (field `crop`)."""
    row = _fetch(rid)
    if not row:
        return _error("not found", 404)
    file = request.files.get("image")
    if not file:
        return _error("image file is required")
    try:
        date = _date_in(request.form.get("date")) or _today()  # no date sent: the day of the upload
        token, crop = images.store(file.stream, images.parse_crop(request.form.get("crop")))
    except (images.ImageError, ValidationError) as e:
        return _error(str(e))
    except StorageError:
        return _error("photo storage is unavailable, try again", 502)
    db = get_db()
    with db:
        db.execute("UPDATE recipes SET image = ?, image_orig = ?, image_crop = ?, image_date = ? WHERE id = ?",
                   (token, token, json.dumps(crop), date, rid))
    images.remove(row["image"], row["image_orig"])
    return jsonify(_photo_payload(token, token, crop, date))


@bp.put("/api/recipes/<int:rid>/image/crop")
@admin_required
def adjust_crop(rid):
    """Change which part of the stored original is shown, without uploading the picture again."""
    row = _fetch(rid)
    if not row:
        return _error("not found", 404)
    if not row["image"]:
        return _error("this recipe has no photo", 409)
    orig = row["image_orig"]
    try:
        crop = images.parse_crop(request.get_json(silent=True))
        if crop is None:
            return _error("crop is required")
        if not orig:  # an older photo: its current picture becomes the stored original
            images.adopt_as_original(row["image"])
            orig = row["image"]
        token, crop = images.recrop(orig, crop)
    except images.ImageError as e:
        return _error(str(e))
    except StorageError:
        return _error("photo storage is unavailable, try again", 502)
    db = get_db()
    with db:
        db.execute("UPDATE recipes SET image = ?, image_orig = ?, image_crop = ? WHERE id = ?",
                   (token, orig, json.dumps(crop), rid))
    images.remove_display(row["image"])
    return jsonify(_photo_payload(token, orig, crop))


@bp.delete("/api/recipes/<int:rid>/image")
@admin_required
def delete_image(rid):
    row = _fetch(rid)
    if not row:
        return _error("not found", 404)
    db = get_db()
    with db:
        db.execute("UPDATE recipes SET image = NULL, image_orig = NULL, image_crop = NULL, image_date = NULL WHERE id = ?", (rid,))
    images.remove(row["image"], row["image_orig"])
    return "", 204


@bp.post("/api/recipes/<int:rid>/photos")
@admin_required
def add_photo(rid):
    """Add one more picture after the cover (multipart field `image`, optional `crop`)."""
    if not _fetch(rid):
        return _error("not found", 404)
    file = request.files.get("image")
    if not file:
        return _error("image file is required")
    db = get_db()
    have = db.execute("SELECT COUNT(*) AS n FROM recipe_photos WHERE recipe_id = ?", (rid,)).fetchone()["n"]
    if have >= MAX_EXTRA_PHOTOS:
        return _error(f"at most {MAX_EXTRA_PHOTOS} extra photos per recipe", 409)
    try:
        date = _date_in(request.form.get("date")) or _today()  # no date sent: the day of the upload
        token, crop = images.store(file.stream, images.parse_crop(request.form.get("crop")))
    except (images.ImageError, ValidationError) as e:
        return _error(str(e))
    except StorageError:
        return _error("photo storage is unavailable, try again", 502)
    with db:
        pid = db.insert("INSERT INTO recipe_photos (recipe_id, image, image_orig, image_crop, photo_date) VALUES (?,?,?,?,?)",
                        (rid, token, token, json.dumps(crop), date))
    return jsonify(id=pid, date=date, token=token, img=images.url(token), thumb=images.url(token, thumb=True),
                   imgOriginal=images.original_url(token), crop=crop), 201


@bp.delete("/api/recipes/<int:rid>/photos/<int:pid>")
@admin_required
def delete_photo(rid, pid):
    db = get_db()
    row = db.execute("SELECT image, image_orig FROM recipe_photos WHERE id = ? AND recipe_id = ?", (pid, rid)).fetchone()
    if not row:
        return _error("not found", 404)
    with db:
        db.execute("DELETE FROM recipe_photos WHERE id = ?", (pid,))
    images.remove(row["image"], row["image_orig"])
    return "", 204


def _all_photos(row) -> list:
    """The cover (if any) followed by the extras, each as {token, orig, crop, row_id}."""
    out = []
    if row["image"]:
        out.append({"token": row["image"], "orig": row["image_orig"], "crop": row["image_crop"],
                    "date": row["image_date"], "row_id": None})
    for r in get_db().execute(
            "SELECT id, image, image_orig, image_crop, photo_date FROM recipe_photos WHERE recipe_id = ? ORDER BY id", (row["id"],)).fetchall():
        out.append({"token": r["image"], "orig": r["image_orig"], "crop": r["image_crop"],
                    "date": r["photo_date"], "row_id": r["id"]})
    return out


@bp.put("/api/recipes/<int:rid>/photos/crop")
@admin_required
def crop_photo(rid):
    """Change the crop of any one photo (cover or extra), found by its token. The photo gets a new token."""
    row = _fetch(rid)
    if not row:
        return _error("not found", 404)
    body = request.get_json(silent=True) or {}
    found = next((p for p in _all_photos(row) if p["token"] == body.get("token")), None)
    if not found:
        return _error("not found", 404)
    try:
        crop = images.parse_crop(body.get("crop"))
        if crop is None:
            return _error("crop is required")
        orig = found["orig"]
        if not orig:  # an older photo: its current picture becomes the stored original
            images.adopt_as_original(found["token"])
            orig = found["token"]
        token, crop = images.recrop(orig, crop)
    except images.ImageError as e:
        return _error(str(e))
    except StorageError:
        return _error("photo storage is unavailable, try again", 502)
    db = get_db()
    with db:
        if found["row_id"] is None:
            db.execute("UPDATE recipes SET image = ?, image_orig = ?, image_crop = ? WHERE id = ?",
                       (token, orig, json.dumps(crop), rid))
        else:
            db.execute("UPDATE recipe_photos SET image = ?, image_orig = ?, image_crop = ? WHERE id = ?",
                       (token, orig, json.dumps(crop), found["row_id"]))
    images.remove_display(found["token"])
    return jsonify(token=token, **_photo_payload(token, orig, crop))


@bp.put("/api/recipes/<int:rid>/photos/order")
@admin_required
def order_photos(rid):
    """Set the order of ALL the photos by token. The first one becomes the cover."""
    row = _fetch(rid)
    if not row:
        return _error("not found", 404)
    order = (request.get_json(silent=True) or {}).get("order")
    current = _all_photos(row)
    if not isinstance(order, list) or sorted(map(str, order)) != sorted(p["token"] for p in current):
        return _error("order must list every photo of the recipe exactly once")
    by_token = {p["token"]: p for p in current}
    wanted = [by_token[t] for t in order]
    try:
        for p in wanted:  # extras need a stored original; an older cover without one adopts its picture
            if not p["orig"]:
                images.adopt_as_original(p["token"])
                p["orig"] = p["token"]
    except StorageError:
        return _error("photo storage is unavailable, try again", 502)
    db = get_db()
    spare = [p["row_id"] for p in current if p["row_id"] is not None]
    with db:
        cover = wanted[0] if wanted else None
        db.execute("UPDATE recipes SET image = ?, image_orig = ?, image_crop = ?, image_date = ? WHERE id = ?",
                   (cover and cover["token"], cover and cover["orig"], cover and cover["crop"], cover and cover["date"], rid))
        rest = wanted[1:]
        for row_id, p in zip(spare, rest):
            db.execute("UPDATE recipe_photos SET image = ?, image_orig = ?, image_crop = ?, photo_date = ? WHERE id = ?",
                       (p["token"], p["orig"], p["crop"], p["date"], row_id))
        for row_id in spare[len(rest):]:
            db.execute("DELETE FROM recipe_photos WHERE id = ?", (row_id,))
    return jsonify(photos=_extra_photos(rid), imgToken=cover and cover["token"])


@bp.put("/api/recipes/<int:rid>/photos/date")
@admin_required
def set_photo_date(rid):
    """Set (or clear, with null) the date of one photo, cover or extra, found by its token."""
    row = _fetch(rid)
    if not row:
        return _error("not found", 404)
    body = request.get_json(silent=True) or {}
    found = next((p for p in _all_photos(row) if p["token"] == body.get("token")), None)
    if not found:
        return _error("not found", 404)
    try:
        date = _date_in(body.get("date"))
    except ValidationError as e:
        return _error(str(e))
    db = get_db()
    with db:
        if found["row_id"] is None:
            db.execute("UPDATE recipes SET image_date = ? WHERE id = ?", (date, rid))
        else:
            db.execute("UPDATE recipe_photos SET photo_date = ? WHERE id = ?", (date, found["row_id"]))
    return jsonify(token=found["token"], date=date)
