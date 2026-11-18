"""Photo handling: validate, auto-rotate, store a full-size and a thumbnail WebP."""
import os
import secrets

from PIL import Image, ImageOps, UnidentifiedImageError

FULL_WIDTH = 1200
THUMB_WIDTH = 480


class ImageError(ValueError):
    pass


def _save(img: Image.Image, path: str, width: int, quality: int) -> None:
    copy = img.copy()
    copy.thumbnail((width, width * 3), Image.LANCZOS)
    copy.save(path, "WEBP", quality=quality, method=4)


def store(stream, upload_dir: str) -> str:
    """Process an uploaded file object and return the base name of the stored image."""
    try:
        img = Image.open(stream)
        img.verify()
        stream.seek(0)
        img = Image.open(stream)
        img = ImageOps.exif_transpose(img).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, SyntaxError):
        raise ImageError("invalid image")
    os.makedirs(upload_dir, exist_ok=True)
    name = secrets.token_hex(8)
    _save(img, os.path.join(upload_dir, f"{name}.webp"), FULL_WIDTH, 82)
    _save(img, os.path.join(upload_dir, f"{name}-t.webp"), THUMB_WIDTH, 75)
    return name


def remove(name: str | None, upload_dir: str) -> None:
    if not name:
        return
    for suffix in (".webp", "-t.webp"):
        try:
            os.remove(os.path.join(upload_dir, name + suffix))
        except OSError:
            pass
