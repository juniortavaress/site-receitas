import json

from flask import Blueprint, jsonify, request

from . import images
from .auth import admin_required
from .db import get_db
from .http import json_etag
from .storage import StorageError
from .parsing import ValidationError, build_search, clean_recipe, normalize, slugify, step_sections

bp = Blueprint("recipes", __name__)

LIST_SQL = """
SELECT r.id, r.name, r.time, r.serves_n, r.serves_unit, r.fav, r.image, r.image_orig, r.image_crop,
       r.difficulty, r.sections, r.steps, r.nutrition,
       c.slug AS cat, c.name AS cat_name
FROM recipes r JOIN categories c ON c.id = r.category_id
"""
SUMMARY_SQL = """
SELECT r.id, r.name, r.time, r.serves_n, r.serves_unit, r.fav, r.image,
       c.slug AS cat, c.name AS cat_name
FROM recipes r JOIN categories c ON c.id = r.category_id
"""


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
    }


def _detail(row) -> dict:
    out = _summary(row)
    out.update(
        img=images.url(row["image"]),
        imgOriginal=images.original_url(row["image_orig"]),
        crop=json.loads(row["image_crop"]) if row["image_crop"] else None,
        servesN=row["serves_n"],
        servesUnit=row["serves_unit"],
        difficulty=row["difficulty"],
        sections=json.loads(row["sections"]),
        steps=step_sections(json.loads(row["steps"])),  # older rows hold a flat list
        nutrition=json.loads(row["nutrition"]) if row["nutrition"] else None,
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
    rows = get_db().execute(sql + " ORDER BY r.id DESC", args).fetchall()
    return json_etag([_summary(r) for r in rows])


@bp.get("/api/recipes/<int:rid>")
def get_recipe(rid):
    row = _fetch(rid)
    if not row:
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
                " sections, steps, nutrition, search) VALUES (?,?,?,?,?,?,?,?,?,?)", values)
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
    with db:
        db.execute("DELETE FROM recipes WHERE id = ?", (rid,))
    images.remove(row["image"], row["image_orig"])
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


def _photo_payload(token, orig, crop):
    return dict(img=images.url(token), thumb=images.url(token, thumb=True),
                imgOriginal=images.original_url(orig), crop=crop)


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
        token, crop = images.store(file.stream, images.parse_crop(request.form.get("crop")))
    except images.ImageError as e:
        return _error(str(e))
    except StorageError:
        return _error("photo storage is unavailable, try again", 502)
    db = get_db()
    with db:
        db.execute("UPDATE recipes SET image = ?, image_orig = ?, image_crop = ? WHERE id = ?",
                   (token, token, json.dumps(crop), rid))
    images.remove(row["image"], row["image_orig"])
    return jsonify(_photo_payload(token, token, crop))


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
        db.execute("UPDATE recipes SET image = NULL, image_orig = NULL, image_crop = NULL WHERE id = ?", (rid,))
    images.remove(row["image"], row["image_orig"])
    return "", 204
