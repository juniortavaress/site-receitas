"""Database access.

SQLite (a local file) is the default. When DATABASE_URL is set, Postgres is used instead
(e.g. Supabase). Both sit behind the small `Database` wrapper so the routes use one syntax:
`?` placeholders, `with db:` for a transaction, `db.insert(...)` to get the new id.
"""
import atexit
import sqlite3

from flask import current_app, g

from .parsing import slugify

try:  # Postgres support is optional for purely local use
    import psycopg
    from psycopg.rows import dict_row
    from psycopg_pool import ConnectionPool
    INTEGRITY_ERRORS = (sqlite3.IntegrityError, psycopg.errors.IntegrityError)
except ImportError:  # pragma: no cover
    psycopg = None
    INTEGRITY_ERRORS = (sqlite3.IntegrityError,)

SQLITE_SCHEMA = """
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
  image_orig  TEXT,
  image_crop  TEXT,
  image_date  DATE,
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
CREATE TABLE IF NOT EXISTS recipe_photos (
  id         INTEGER PRIMARY KEY,
  recipe_id  INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  image      TEXT NOT NULL,
  image_orig TEXT NOT NULL,
  image_crop TEXT,
  photo_date DATE
);
CREATE INDEX IF NOT EXISTS idx_recipe_photos_recipe ON recipe_photos(recipe_id);
"""

POSTGRES_SCHEMA = SQLITE_SCHEMA.replace("INTEGER PRIMARY KEY", "SERIAL PRIMARY KEY").replace(
    "created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP",
    "created_at  TIMESTAMPTZ NOT NULL DEFAULT now()",
)

NEW_COLUMNS = (  # added after the first release: (table, column, type)
    ("recipes", "image_orig", "TEXT"), ("recipes", "image_crop", "TEXT"),
    ("recipes", "image_date", "DATE"), ("recipe_photos", "photo_date", "DATE"),
)

DEFAULT_CATEGORIES = ("Doces", "Massas", "Carnes", "Peixes", "Lanches")
_pools: dict = {}


class Database:
    """Thin wrapper giving SQLite and Postgres connections the same small interface."""

    def __init__(self, conn, postgres: bool):
        self.conn = conn
        self.postgres = postgres

    def _sql(self, sql: str) -> str:
        return sql.replace("?", "%s") if self.postgres else sql

    def execute(self, sql: str, params=()):
        return self.conn.execute(self._sql(sql), params)

    def executemany(self, sql: str, rows):
        if self.postgres:
            with self.conn.cursor() as cur:
                cur.executemany(self._sql(sql), rows)
        else:
            self.conn.executemany(sql, rows)

    def insert(self, sql: str, params=()) -> int:
        """Run an INSERT and return the generated id."""
        if self.postgres:
            return self.execute(sql + " RETURNING id", params).fetchone()["id"]
        return self.conn.execute(sql, params).lastrowid

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        if exc_type is None:
            self.conn.commit()
        else:
            self.conn.rollback()
        return False


@atexit.register
def _close_pools():
    for pool in _pools.values():
        pool.close()


def _is_postgres(url) -> bool:
    return bool(url) and url.startswith(("postgres://", "postgresql://"))


def _pool(url: str):
    if url not in _pools:
        _pools[url] = ConnectionPool(
            url, min_size=1, max_size=5, max_idle=300, open=True,
            kwargs={"row_factory": dict_row, "prepare_threshold": None, "connect_timeout": 10},
            check=ConnectionPool.check_connection,  # replaces connections the server dropped while idle
        )
    return _pools[url]


def connect_sqlite(path) -> sqlite3.Connection:
    conn = sqlite3.connect(path, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


def get_db() -> Database:
    if "db" not in g:
        url = current_app.config.get("DATABASE_URL")
        if _is_postgres(url):
            g.db = Database(_pool(url).getconn(timeout=10), postgres=True)
        else:
            g.db = Database(connect_sqlite(current_app.config["DB_PATH"]), postgres=False)
    return g.db


def close_db(_exc=None):
    db = g.pop("db", None)
    if db is None:
        return
    if db.postgres:
        db.conn.rollback()  # reads leave a transaction open; end it quietly so the pool does not warn on every request
        _pool(current_app.config["DATABASE_URL"]).putconn(db.conn)
    else:
        db.conn.close()


def init_db(config) -> None:
    """Create tables (idempotent) and the default categories on first run."""
    url = config.get("DATABASE_URL")
    if _is_postgres(url):
        with psycopg.connect(url, row_factory=dict_row, connect_timeout=10) as conn:
            # Several gunicorn workers boot at once; serialise the schema work.
            conn.execute("SELECT pg_advisory_xact_lock(7265637)")
            conn.execute(POSTGRES_SCHEMA)
            for table, col, kind in NEW_COLUMNS:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {kind}")
            conn.execute("UPDATE recipes SET image_date = created_at::date WHERE image_date IS NULL")
            db = Database(conn, postgres=True)
            _seed_categories(db)
        return
    conn = connect_sqlite(config["DB_PATH"])
    with conn:
        conn.executescript(SQLITE_SCHEMA)
        for table, col, kind in NEW_COLUMNS:
            if col not in {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {kind}")
        # the one date column is never empty: without a photo date it holds the day the recipe was created
        conn.execute("UPDATE recipes SET image_date = date(created_at) WHERE image_date IS NULL")
        _seed_categories(Database(conn, postgres=False))
    conn.close()


def _seed_categories(db: Database) -> None:
    if not db.execute("SELECT 1 FROM categories LIMIT 1").fetchone():
        db.executemany(
            "INSERT INTO categories (slug, name) VALUES (?, ?)",
            [(slugify(n), n) for n in DEFAULT_CATEGORIES],
        )
