import json

from flask import Blueprint, current_app, jsonify, request

from . import images
from .auth import admin_required
from .db import get_db
from .http import json_etag
from .parsing import ValidationError, build_search, clean_recipe, normalize, slugify

bp = Blueprint("recipes", __name__)

LIST_SQL = """
SELECT r.id, r.name, r.time, r.serves_n, r.serves_unit, r.fav, r.image,
       r.difficulty, r.sections, r.steps, r.nutrition,
       c.slug AS cat, c.name AS cat_name
FROM recipes r JOIN categories c ON c.id = r.category_id
"""
SUMMARY_SQL = """
SELECT r.id, r.name, r.time, r.serves_n, r.serves_unit, r.fav, r.image,
       c.slug AS cat, c.name AS cat_name
FROM recipes r JOIN categories c ON c.id = r.category_id
"""


def _img(name, thumb=False):
    return f"/uploads/{name}{'-t' if thumb else ''}.webp" if name else None


def _summary(row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "cat": row["cat"],
        "catName": row["cat_name"],
        "time": row["time"],
        "serves": f"{row['serves_n']} {row['serves_unit']}",
        "fav": bool(row["fav"]),
        "img": _img(row["image"], thumb=True),
    }


def _detail(row) -> dict:
    out = _summary(row)
    out.update(
        img=_img(row["image"]),
        servesN=row["serves_n"],
        servesUnit=row["serves_unit"],
        difficulty=row["difficulty"],
        sections=json.loads(row["sections"]),
        steps=json.loads(row["steps"]),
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
            cur = db.execute(
                "INSERT INTO recipes (name, category_id, time, serves_n, serves_unit, difficulty,"
                " sections, steps, nutrition, search) VALUES (?,?,?,?,?,?,?,?,?,?)", values)
            return cur.lastrowid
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
    images.remove(row["image"], current_app.config["UPLOAD_DIR"])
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


@bp.post("/api/recipes/<int:rid>/image")
@admin_required
def upload_image(rid):
    row = _fetch(rid)
    if not row:
        return _error("not found", 404)
    file = request.files.get("image")
    if not file:
        return _error("image file is required")
    upload_dir = current_app.config["UPLOAD_DIR"]
    try:
        name = images.store(file.stream, upload_dir)
    except images.ImageError as e:
        return _error(str(e))
    db = get_db()
    with db:
        db.execute("UPDATE recipes SET image = ? WHERE id = ?", (name, rid))
    images.remove(row["image"], upload_dir)
    return jsonify(img=_img(name), thumb=_img(name, thumb=True))


@bp.delete("/api/recipes/<int:rid>/image")
@admin_required
def delete_image(rid):
    row = _fetch(rid)
    if not row:
        return _error("not found", 404)
    db = get_db()
    with db:
        db.execute("UPDATE recipes SET image = NULL WHERE id = ?", (rid,))
    images.remove(row["image"], current_app.config["UPLOAD_DIR"])
    return "", 204
