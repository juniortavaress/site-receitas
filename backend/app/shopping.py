from flask import Blueprint, jsonify, request

from .auth import admin_required
from .db import get_db

bp = Blueprint("shopping", __name__)

SQL = """
SELECT s.id, s.recipe_id, s.qty, s.name, s.bought, r.name AS recipe, r.image
FROM shopping s LEFT JOIN recipes r ON r.id = s.recipe_id
ORDER BY s.id
"""
MAX_ITEMS = 200


@bp.get("/api/shopping")
def get_shopping():
    groups: dict = {}
    for r in get_db().execute(SQL).fetchall():
        g = groups.setdefault(r["recipe_id"], {
            "recipeId": r["recipe_id"], "title": r["recipe"],
            "img": f"/uploads/{r['image']}-t.webp" if r["image"] else None, "items": [],
        })
        g["items"].append({"id": r["id"], "qty": r["qty"], "name": r["name"], "bought": bool(r["bought"])})
    resp = jsonify(groups=list(groups.values()))
    resp.headers["Cache-Control"] = "no-store"
    return resp


@bp.put("/api/shopping/recipes/<int:rid>")
@admin_required
def set_recipe_items(rid):
    """Idempotently replace the shopping items coming from one recipe."""
    items = (request.get_json(silent=True) or {}).get("items")
    if not isinstance(items, list) or len(items) > MAX_ITEMS:
        return jsonify(error="items must be a list"), 422
    clean = []
    for it in items:
        if not isinstance(it, dict) or not isinstance(it.get("name"), str) or not it["name"].strip():
            return jsonify(error="invalid item"), 422
        clean.append((rid, str(it.get("qty") or "")[:20], it["name"].strip()[:200]))
    db = get_db()
    if not db.execute("SELECT 1 FROM recipes WHERE id = ?", (rid,)).fetchone():
        return jsonify(error="not found"), 404
    with db:
        db.execute("DELETE FROM shopping WHERE recipe_id = ?", (rid,))
        db.executemany("INSERT INTO shopping (recipe_id, qty, name) VALUES (?,?,?)", clean)
    return jsonify(count=len(clean))


@bp.delete("/api/shopping/recipes/<int:rid>")
@admin_required
def remove_recipe_items(rid):
    db = get_db()
    with db:
        db.execute("DELETE FROM shopping WHERE recipe_id = ?", (rid,))
    return "", 204


@bp.post("/api/shopping/items")
@admin_required
def add_item():
    name = ((request.get_json(silent=True) or {}).get("name") or "").strip()
    if not name or len(name) > 200:
        return jsonify(error="invalid name"), 422
    db = get_db()
    with db:
        cur = db.execute("INSERT INTO shopping (recipe_id, name) VALUES (NULL, ?)", (name,))
    return jsonify(id=cur.lastrowid, qty="", name=name, bought=False), 201


@bp.patch("/api/shopping/items/<int:iid>")
@admin_required
def update_item(iid):
    bought = (request.get_json(silent=True) or {}).get("bought")
    if not isinstance(bought, bool):
        return jsonify(error="bought must be a boolean"), 422
    db = get_db()
    with db:
        cur = db.execute("UPDATE shopping SET bought = ? WHERE id = ?", (int(bought), iid))
    if not cur.rowcount:
        return jsonify(error="not found"), 404
    return jsonify(id=iid, bought=bought)


@bp.delete("/api/shopping/items/<int:iid>")
@admin_required
def delete_item(iid):
    db = get_db()
    with db:
        db.execute("DELETE FROM shopping WHERE id = ?", (iid,))
    return "", 204
