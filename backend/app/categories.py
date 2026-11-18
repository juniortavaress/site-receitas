import sqlite3

from flask import Blueprint, jsonify, request

from .auth import admin_required
from .db import get_db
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
        "img": f"/uploads/{r['image']}-t.webp" if r["image"] else None,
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
            cur = db.execute("INSERT INTO categories (slug, name) VALUES (?, ?)", (slug, name))
    except sqlite3.IntegrityError:
        return jsonify(error="category already exists"), 409
    return jsonify(id=cur.lastrowid, slug=slug, name=name, count=0, img=None), 201
