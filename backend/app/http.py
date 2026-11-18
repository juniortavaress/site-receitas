"""Small response helpers shared by the route modules."""
import hashlib
import json
import re

from flask import Response, request


def json_etag(data, status: int = 200) -> Response:
    """JSON response that answers 304 when the client already has the same bytes."""
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    etag = '"' + hashlib.md5(body.encode()).hexdigest()[:16] + '"'
    # Flask-Compress appends ":gzip" (or similar) to the ETag it sends, so compare the base value.
    sent = re.sub(r':[a-z]+"$', '"', request.headers.get("If-None-Match", "").removeprefix("W/"))
    if sent == etag:
        resp = Response(status=304)
    else:
        resp = Response(body, status=status, mimetype="application/json")
    resp.headers["ETag"] = etag
    resp.headers["Cache-Control"] = "no-cache"
    return resp
