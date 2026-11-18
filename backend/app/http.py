"""Small response helpers shared by the route modules."""
import hashlib
import json

from flask import Response, request


def json_etag(data, status: int = 200) -> Response:
    """JSON response that answers 304 when the client already has the same bytes."""
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    etag = '"' + hashlib.md5(body.encode()).hexdigest()[:16] + '"'
    if request.headers.get("If-None-Match") == etag:
        resp = Response(status=304)
    else:
        resp = Response(body, status=status, mimetype="application/json")
    resp.headers["ETag"] = etag
    resp.headers["Cache-Control"] = "no-cache"
    return resp
