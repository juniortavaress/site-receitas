"""SQLite access: one connection per request, WAL mode, schema created on boot."""
import sqlite3

from flask import current_app, g

from .parsing import slugify

SCHEMA = """
CREATE TABLE IF NOT EXISTS categories (
  id   INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS recipes (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  time        TEXT NOT NULL DEFAULT '',
  serves_n    INTEGER NOT NULL DEFAULT 1,
  serves_unit TEXT NOT NULL DEFAULT 'porções',
  difficulty  TEXT NOT NULL DEFAULT 'Fácil',
  image       TEXT,
  fav         INTEGER NOT NULL DEFAULT 0,
  sections    TEXT NOT NULL DEFAULT '[]',
  steps       TEXT NOT NULL DEFAULT '[]',
  nutrition   TEXT,
  search      TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_recipes_category ON recipes(category_id);
CREATE TABLE IF NOT EXISTS shopping (
  id        INTEGER PRIMARY KEY,
  recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
  qty       TEXT NOT NULL DEFAULT '',
  name      TEXT NOT NULL,
  bought    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_shopping_recipe ON shopping(recipe_id);
"""

DEFAULT_CATEGORIES = ("Doces", "Massas", "Carnes", "Peixes", "Lanches")


def connect(path) -> sqlite3.Connection:
    conn = sqlite3.connect(path, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        g.db = connect(current_app.config["DB_PATH"])
    return g.db


def close_db(_exc=None):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


def init_db(path) -> None:
    conn = connect(path)
    with conn:
        conn.executescript(SCHEMA)
        if not conn.execute("SELECT 1 FROM categories LIMIT 1").fetchone():
            conn.executemany(
                "INSERT INTO categories (slug, name) VALUES (?, ?)",
                [(slugify(n), n) for n in DEFAULT_CATEGORIES],
            )
    conn.close()
