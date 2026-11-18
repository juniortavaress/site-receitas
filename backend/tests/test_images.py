import io
import os

from PIL import Image, ImageDraw

from app import images
from conftest import RECIPE


def scene(size, block):
    """Flat grey picture with one colourful, detailed block (the 'food')."""
    img = Image.new("RGB", size, (150, 150, 150))
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = block
    for i, x in enumerate(range(x0, x1, 12)):
        d.rectangle([x, y0, x + 6, y1], fill=(220, 40, 30) if i % 2 else (250, 190, 20))
    return img


def saturated_pixels(img):
    return sum(1 for p in img.convert("HSV").getdata() if p[1] > 120)


def test_crop_is_4_by_3_for_any_shape():
    for size in [(1600, 600), (900, 1600), (1000, 1000), (1200, 900), (4000, 3000), (300, 100)]:
        w, h = images.crop_to_card(Image.new("RGB", size)).size
        assert abs(w / h - 4 / 3) < 0.02, (size, (w, h))


def test_wide_photo_keeps_the_food_on_the_right():
    img = scene((1600, 600), (1100, 100, 1500, 500))
    out = images.crop_to_card(img)
    assert out.size == (800, 600)
    assert saturated_pixels(out) >= saturated_pixels(img) * 0.95  # nothing important cut off


def test_wide_photo_keeps_the_food_on_the_left():
    img = scene((1600, 600), (100, 100, 500, 500))
    assert saturated_pixels(images.crop_to_card(img)) >= saturated_pixels(img) * 0.95


def test_tall_photo_keeps_the_food_at_the_bottom():
    img = scene((900, 1600), (100, 1100, 800, 1500))
    out = images.crop_to_card(img)
    assert out.size == (900, 675)
    assert saturated_pixels(out) >= saturated_pixels(img) * 0.95


def test_already_4_by_3_is_untouched():
    img = Image.new("RGB", (1200, 900))
    assert images.crop_to_card(img) is img


def test_upload_is_stored_cropped(client, recipe, app):
    buf = io.BytesIO()
    scene((1800, 700), (1300, 100, 1700, 600)).save(buf, "JPEG")
    buf.seek(0)
    body = client.post(f"/api/recipes/{recipe['id']}/image", data={"image": (buf, "wide.jpg")}).get_json()
    full = Image.open(os.path.join(app.config["UPLOAD_DIR"], os.path.basename(body["img"])))
    thumb = Image.open(os.path.join(app.config["UPLOAD_DIR"], os.path.basename(body["thumb"])))
    assert abs(full.size[0] / full.size[1] - 4 / 3) < 0.01
    assert thumb.size == (480, 360)
    assert saturated_pixels(full) > 1000  # the colourful block survived the crop
