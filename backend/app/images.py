"""Photo handling.

For each recipe photo three WebP files are kept:
  <token>-o.webp   the WHOLE picture (at most 2400 px) so the crop can be adjusted again later
  <token>.webp     the 4:3 crop shown on the recipe page (1200 px wide)
  <token>-t.webp   the same crop, small, for the cards (480 px wide)
A crop is {x, y, w}: left edge, top edge and width, each as a fraction (0..1) of the whole picture;
the height follows from the 4:3 shape.
"""
import io
import json
import logging
import secrets

from flask import current_app
from PIL import Image, ImageChops, ImageFilter, ImageOps, UnidentifiedImageError

from .storage import StorageError

ORIGINAL_MAX = 2400
FULL_WIDTH = 1200
THUMB_WIDTH = 480
RATIO = 4 / 3  # the shape of every recipe card and of the polaroid on the recipe page
log = logging.getLogger(__name__)


class ImageError(ValueError):
    pass


# ---------------------------------------------------------------- choosing the crop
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


def card_box(img: Image.Image) -> tuple[int, int, int, int]:
    """Automatic 4:3 crop box: the part of the picture with the most detail and warm colour (the food)."""
    w, h = img.size
    if abs(w / h - RATIO) < 0.01:
        return (0, 0, w, h)
    wide = w / h > RATIO
    small = img.copy()
    small.thumbnail((200, 200))
    sw, sh = small.size
    hue, sat, _ = small.convert("HSV").split()
    # Food is mostly warm (reds, oranges, yellows, browns); green foliage and blue skies are not.
    warm = hue.point(lambda x: 255 if (x < 36 or x > 235) else 70)
    detail = ImageChops.add(small.convert("L").filter(ImageFilter.FIND_EDGES), ImageChops.multiply(sat, warm), scale=2)
    if wide:
        energy = list(detail.resize((sw, 1), Image.BOX).tobytes())
        cw = round(h * RATIO)
        start = _window(energy, max(1, round(sw * cw / w)))
        left = round(start / max(1, sw - round(sw * cw / w)) * (w - cw)) if w > cw else 0
        return (left, 0, left + cw, h)
    energy = list(detail.resize((1, sh), Image.BOX).tobytes())
    ch = round(w / RATIO)
    start = _window(energy, max(1, round(sh * ch / h)))
    top = round(start / max(1, sh - round(sh * ch / h)) * (h - ch)) if h > ch else 0
    return (0, top, w, top + ch)


def crop_to_card(img: Image.Image) -> Image.Image:
    box = card_box(img)
    return img if box == (0, 0, *img.size) else img.crop(box)


def parse_crop(raw) -> dict | None:
    """Validate a crop sent by the browser ('{"x":.1,"y":0,"w":.8}' or a dict). None = choose automatically."""
    if raw in (None, ""):
        return None
    try:
        data = json.loads(raw) if isinstance(raw, (str, bytes)) else raw
        x, y, w = (float(data[k]) for k in ("x", "y", "w"))
    except (ValueError, TypeError, KeyError):
        raise ImageError("invalid crop")
    if not (0 <= x <= 1 and 0 <= y <= 1 and 0 < w <= 1):
        raise ImageError("invalid crop")
    return {"x": x, "y": y, "w": w}


def box_from_crop(img: Image.Image, crop: dict) -> tuple[int, int, int, int]:
    """Pixel box for a crop, nudged back inside the picture if it sticks out."""
    W, H = img.size
    cw = min(crop["w"] * W, W, H * RATIO)
    ch = cw / RATIO
    left = min(max(crop["x"] * W, 0), W - cw)
    top = min(max(crop["y"] * H, 0), H - ch)
    return (round(left), round(top), min(W, round(left + cw)), min(H, round(top + ch)))


def normalize(box, size) -> dict:
    W, H = size
    return {"x": round(box[0] / W, 4), "y": round(box[1] / H, 4), "w": round((box[2] - box[0]) / W, 4)}


# ---------------------------------------------------------------- files
def _encode(img: Image.Image, width: int, quality: int) -> bytes:
    copy = img.copy()
    copy.thumbnail((width, width * 3), Image.LANCZOS)
    buf = io.BytesIO()
    copy.save(buf, "WEBP", quality=quality, method=4)
    return buf.getvalue()


def _variants(token: str, original: Image.Image, box) -> dict:
    cropped = original.crop(box)
    return {f"{token}.webp": _encode(cropped, FULL_WIDTH, 82), f"{token}-t.webp": _encode(cropped, THUMB_WIDTH, 75)}


def storage():
    return current_app.extensions["storage"]


def url(name, thumb: bool = False):
    """Public URL of the cropped photo (or None when the recipe has no photo)."""
    return storage().url(f"{name}{'-t' if thumb else ''}.webp") if name else None


def original_url(token):
    return storage().url(f"{token}-o.webp") if token else None


def _save_all(files: dict) -> None:
    saved = []
    try:
        for name, data in files.items():
            storage().save(name, data)
            saved.append(name)
    except StorageError:
        storage().delete(saved)
        raise


def store(stream, crop: dict | None = None) -> tuple[str, dict]:
    """Process an uploaded picture. Returns (token, crop actually used)."""
    try:
        img = Image.open(stream)
        img.verify()
        stream.seek(0)
        img = Image.open(stream)
        original = ImageOps.exif_transpose(img).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, SyntaxError):
        raise ImageError("invalid image")
    original.thumbnail((ORIGINAL_MAX, ORIGINAL_MAX), Image.LANCZOS)
    box = box_from_crop(original, crop) if crop else card_box(original)
    token = secrets.token_hex(8)
    _save_all({f"{token}-o.webp": _encode(original, ORIGINAL_MAX, 85), **_variants(token, original, box)})
    return token, normalize(box, original.size)


def recrop(orig_token: str, crop: dict) -> tuple[str, dict]:
    """New 4:3 files from the stored original. A new name is used so browsers drop the cached old crop."""
    try:
        original = Image.open(io.BytesIO(storage().read(f"{orig_token}-o.webp"))).convert("RGB")
    except (UnidentifiedImageError, OSError):
        raise ImageError("original photo is not available")
    box = box_from_crop(original, crop)
    token = secrets.token_hex(8)
    _save_all(_variants(token, original, box))
    return token, normalize(box, original.size)


def adopt_as_original(token: str) -> None:
    """Photos saved before originals were kept: use the current 4:3 picture as the original from now on."""
    _save_all({f"{token}-o.webp": storage().read(f"{token}.webp")})


def remove_display(token: str | None) -> None:
    """Delete only the cropped files (best effort: a failing storage must never block editing)."""
    if not token:
        return
    try:
        storage().delete([f"{token}.webp", f"{token}-t.webp"])
    except StorageError:
        log.warning("could not delete photo %s", token)


def remove(token: str | None, orig: str | None = None) -> None:
    remove_display(token)
    if orig:
        try:
            storage().delete([f"{orig}-o.webp"])
        except StorageError:
            log.warning("could not delete original %s", orig)
