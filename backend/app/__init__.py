import os

from flask import Flask, jsonify, send_from_directory
from flask_compress import Compress
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

from . import auth, categories, db, recipes, shopping, storage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def create_app(config: dict | None = None) -> Flask:
    app = Flask(__name__, static_folder=None)
    password = os.environ.get("ADMIN_PASSWORD", "").strip()  # pasted values often carry a stray space/newline
    data_dir = os.path.abspath(os.environ.get("DATA_DIR", os.path.join(ROOT, "data")))
    app.config.update(
        ADMIN_PASSWORD=password,
        SECRET_KEY=os.environ.get("SECRET_KEY") or auth.derive_secret(password or "unset"),
        DATA_DIR=data_dir,
        MAX_CONTENT_LENGTH=12 * 1024 * 1024,
        DATABASE_URL=os.environ.get("DATABASE_URL", ""),
        SUPABASE_URL=os.environ.get("SUPABASE_URL", ""),
        SUPABASE_SERVICE_KEY=os.environ.get("SUPABASE_SERVICE_KEY", ""),
        SUPABASE_BUCKET=os.environ.get("SUPABASE_BUCKET", "recipes"),
        STATIC_DIR=os.environ.get("STATIC_DIR", os.path.join(os.path.dirname(ROOT), "frontend", "dist")),
    )
    app.config.update(config or {})
    app.config.setdefault("DB_PATH", os.path.join(app.config["DATA_DIR"], "recipes.db"))
    app.config.setdefault("UPLOAD_DIR", os.path.join(app.config["DATA_DIR"], "uploads"))

    if os.environ.get("TRUST_PROXY") == "1":
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
    Compress(app)
    app.extensions["storage"] = storage.from_config(app.config)
    db.init_db(app.config)
    app.teardown_appcontext(db.close_db)
    for module in (auth, categories, recipes, shopping):
        app.register_blueprint(module.bp)

    if isinstance(app.extensions["storage"], storage.LocalStorage):
        @app.get("/uploads/<path:name>")
        def uploads(name):
            resp = send_from_directory(app.config["UPLOAD_DIR"], name, max_age=31536000)
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            return resp

    @app.get("/api/health")
    def health():
        return jsonify(ok=True)  # no database work: cheap to ping from an uptime monitor

    @app.errorhandler(HTTPException)
    def http_error(e):
        return jsonify(error=e.description), e.code

    @app.get("/", defaults={"path": ""})
    @app.get("/<path:path>")
    def spa(path):
        if path.startswith("api/"):
            return jsonify(error="not found"), 404
        static = app.config["STATIC_DIR"]
        if path and os.path.isfile(os.path.join(static, path)):
            resp = send_from_directory(static, path)
            if path.startswith("assets/"):  # hashed filenames from Vite
                resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            elif path in ("sw.js", "manifest.webmanifest"):  # always revalidate so app updates reach the phone
                resp.headers["Cache-Control"] = "no-cache"
            return resp
        if not os.path.isfile(os.path.join(static, "index.html")):
            return jsonify(error="frontend not built"), 404
        resp = send_from_directory(static, "index.html")
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    return app
