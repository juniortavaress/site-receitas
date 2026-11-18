from flask import Blueprint, jsonify, request

from .auth import admin_required
from . import images
from .db import INTEGRITY_ERRORS, get_db
from .http import json_etag
from .parsing import slugify

bp = Blueprint("categories", __name__)

SQL = """
SELECT c.id, c.slug, c.name, COUNT(r.id) AS count,
       (SELECT image FROM recipes WHERE category_id = c.id AND image IS NOT NULL
        ORDER BY id DESC LIMIT 1) AS image
FROM categories c LEFT JOIN recipes r ON r.category_id = c.id
GROUP BY c.id ORDER BY c.id
"""


def _row(r) -> dict:
    return {
        "id": r["id"], "slug": r["slug"], "name": r["name"], "count": r["count"],
        "img": images.url(r["image"], thumb=True),
    }


@bp.get("/api/categories")
def list_categories():
    return json_etag([_row(r) for r in get_db().execute(SQL).fetchall()])


@bp.post("/api/categories")
@admin_required
def create_category():
    name = ((request.get_json(silent=True) or {}).get("name") or "").strip()
    slug = slugify(name)
    if not slug or len(name) > 40:
        return jsonify(error="invalid name"), 422
    db = get_db()
    try:
        with db:
            new_id = db.insert("INSERT INTO categories (slug, name) VALUES (?, ?)", (slug, name))
    except INTEGRITY_ERRORS:
        return jsonify(error="category already exists"), 409
    return jsonify(id=new_id, slug=slug, name=name, count=0, img=None), 201


def _clean_name(raw):
    name = (raw or "").strip()
    slug = slugify(name)
    return (name, slug) if slug and len(name) <= 40 else (None, None)


@bp.put("/api/categories/<int:cid>")
@admin_required
def rename_category(cid):
    name, slug = _clean_name((request.get_json(silent=True) or {}).get("name"))
    if not name:
        return jsonify(error="invalid name"), 422
    db = get_db()
    if not db.execute("SELECT 1 FROM categories WHERE id = ?", (cid,)).fetchone():
        return jsonify(error="not found"), 404
    try:
        with db:
            db.execute("UPDATE categories SET name = ?, slug = ? WHERE id = ?", (name, slug, cid))
    except INTEGRITY_ERRORS:
        return jsonify(error="category already exists"), 409
    return jsonify(id=cid, slug=slug, name=name)


@bp.delete("/api/categories/<int:cid>")
@admin_required
def delete_category(cid):
    """Only empty categories can go, and the last one always stays so recipes can still be created."""
    db = get_db()
    if not db.execute("SELECT 1 FROM categories WHERE id = ?", (cid,)).fetchone():
        return jsonify(error="not found"), 404
    if db.execute("SELECT COUNT(*) AS n FROM recipes WHERE category_id = ?", (cid,)).fetchone()["n"]:
        return jsonify(error="category has recipes"), 409
    if db.execute("SELECT COUNT(*) AS n FROM categories").fetchone()["n"] <= 1:
        return jsonify(error="keep at least one category"), 409
    with db:
        db.execute("DELETE FROM categories WHERE id = ?", (cid,))
    return "", 204
