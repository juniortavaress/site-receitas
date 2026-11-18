"""Photo handling: validate, auto-rotate, store a full-size and a thumbnail WebP."""
import io
import logging
import secrets

from flask import current_app
from PIL import Image, ImageOps, UnidentifiedImageError

from .storage import StorageError

FULL_WIDTH = 1200
THUMB_WIDTH = 480
log = logging.getLogger(__name__)


class ImageError(ValueError):
    pass


def _webp(img: Image.Image, width: int, quality: int) -> bytes:
    copy = img.copy()
    copy.thumbnail((width, width * 3), Image.LANCZOS)
    buf = io.BytesIO()
    copy.save(buf, "WEBP", quality=quality, method=4)
    return buf.getvalue()


def storage():
    return current_app.extensions["storage"]


def url(name, thumb: bool = False):
    """Public URL of a stored photo (or None when the recipe has no photo)."""
    return storage().url(f"{name}{'-t' if thumb else ''}.webp") if name else None


def store(stream) -> str:
    """Process an uploaded file object and return the base name of the stored image."""
    try:
        img = Image.open(stream)
        img.verify()
        stream.seek(0)
        img = Image.open(stream)
        img = ImageOps.exif_transpose(img).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, SyntaxError):
        raise ImageError("invalid image")
    name = secrets.token_hex(8)
    files = {f"{name}.webp": _webp(img, FULL_WIDTH, 82), f"{name}-t.webp": _webp(img, THUMB_WIDTH, 75)}
    saved = []
    try:
        for fname, data in files.items():
            storage().save(fname, data)
            saved.append(fname)
    except StorageError:
        storage().delete(saved)
        raise
    return name


def remove(name: str | None) -> None:
    """Best effort: a failing storage must never block editing or deleting a recipe."""
    if not name:
        return
    try:
        storage().delete([f"{name}.webp", f"{name}-t.webp"])
    except StorageError:
        log.warning("could not delete photo %s", name)
