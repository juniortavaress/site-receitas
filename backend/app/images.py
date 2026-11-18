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


RATIO = 4 / 3  # the shape of every recipe card and the polaroid on the recipe page


def _window(energy: list[float], length: int, centre_bias: float = 0.35) -> int:
    """Start index of the `length`-wide window with the most energy, leaning gently to the middle."""
    span = len(energy) - length
    if span <= 0:
        return 0
    running = sum(energy[:length])
    best, best_score = 0, None
    for start in range(span + 1):
        if start:
            running += energy[start + length - 1] - energy[start - 1]
        off_centre = abs(start - span / 2) / (span / 2)
        score = running * (1 - centre_bias * off_centre)
        if best_score is None or score > best_score:
            best, best_score = start, score
    return best


def crop_to_card(img: Image.Image) -> Image.Image:
    """Crop to 4:3, keeping the part of the picture with the most detail and colour (the food),
    instead of blindly cutting the middle."""
    w, h = img.size
    if abs(w / h - RATIO) < 0.01:
        return img
    wide = w / h > RATIO
    small = img.copy()
    small.thumbnail((200, 200))
    sw, sh = small.size
    from PIL import ImageChops, ImageFilter  # local import: only needed here
    hue, sat, _ = small.convert("HSV").split()
    # Food is mostly warm (reds, oranges, yellows, browns); green foliage and blue skies are not.
    warm = hue.point(lambda x: 255 if (x < 36 or x > 235) else 70)
    detail = ImageChops.add(small.convert("L").filter(ImageFilter.FIND_EDGES), ImageChops.multiply(sat, warm), scale=2)
    if wide:
        energy = list(detail.resize((sw, 1), Image.BOX).tobytes())
        cw = round(h * RATIO)
        start = _window(energy, max(1, round(sw * cw / w)))
        left = round(start / max(1, sw - round(sw * cw / w)) * (w - cw)) if w > cw else 0
        return img.crop((left, 0, left + cw, h))
    energy = list(detail.resize((1, sh), Image.BOX).tobytes())
    ch = round(w / RATIO)
    start = _window(energy, max(1, round(sh * ch / h)))
    top = round(start / max(1, sh - round(sh * ch / h)) * (h - ch)) if h > ch else 0
    return img.crop((0, top, w, top + ch))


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
        img = crop_to_card(ImageOps.exif_transpose(img).convert("RGB"))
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
