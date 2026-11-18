"""Single-owner auth: public reads, password-protected writes via a signed cookie."""
import hashlib
import hmac
import time
from functools import wraps

from flask import Blueprint, current_app, jsonify, request
from itsdangerous import BadSignature, URLSafeTimedSerializer

bp = Blueprint("auth", __name__)
COOKIE = "session"
MAX_AGE = 60 * 60 * 24 * 30
_failures: dict[str, list[float]] = {}


def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="admin")


def derive_secret(password: str) -> str:
    return hmac.new(b"site-receitas", password.encode(), hashlib.sha256).hexdigest()


def is_admin() -> bool:
    token = request.cookies.get(COOKIE)
    if not token:
        return False
    try:
        return _serializer().loads(token, max_age=MAX_AGE) == "admin"
    except BadSignature:
        return False


def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not current_app.config["ADMIN_PASSWORD"]:
            return jsonify(error="ADMIN_PASSWORD is not configured"), 503
        if not is_admin():
            return jsonify(error="unauthorized"), 401
        return fn(*args, **kwargs)

    return wrapper


def _throttled(ip: str) -> bool:
    now = time.time()
    recent = [t for t in _failures.get(ip, []) if now - t < 60]
    _failures[ip] = recent
    return len(recent) >= 5


@bp.get("/api/me")
def me():
    resp = jsonify(admin=is_admin())
    resp.headers["Cache-Control"] = "no-store"
    return resp


@bp.post("/api/login")
def login():
    password = current_app.config["ADMIN_PASSWORD"]
    if not password:
        return jsonify(error="ADMIN_PASSWORD is not configured"), 503
    ip = request.remote_addr or "?"
    if _throttled(ip):
        return jsonify(error="too many attempts"), 429
    given = (request.get_json(silent=True) or {}).get("password")
    given = given.strip() if isinstance(given, str) else given
    if not isinstance(given, str) or not hmac.compare_digest(given.encode(), password.encode()):
        _failures.setdefault(ip, []).append(time.time())
        return jsonify(error="wrong password"), 401
    resp = jsonify(admin=True)
    resp.set_cookie(
        COOKIE, _serializer().dumps("admin"), max_age=MAX_AGE,
        httponly=True, samesite="Lax", secure=request.is_secure,
    )
    return resp


@bp.post("/api/logout")
def logout():
    resp = jsonify(admin=False)
    resp.delete_cookie(COOKIE)
    return resp
