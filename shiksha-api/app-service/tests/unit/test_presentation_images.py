import io

import pytest
from PIL import Image
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.oxml.ns import qn

from app.services.presentation import docparser, template, utils


def encode(size, fmt, mode="RGB"):
    buf = io.BytesIO()
    image = Image.new(mode, size)
    # Pillow writes a one-frame MPO as a plain JPEG
    extra = {"save_all": True, "append_images": [image.copy()]} if fmt == "MPO" else {}
    image.save(buf, format=fmt, **extra)
    return buf.getvalue()


def test_wikimedia_gives_the_thumbnail_and_filters_on_the_original():
    def page(name):
        return {"title": name, "imageinfo": [{"url": "https://w.org/" + name, "thumburl": "https://w.org/thumb/" + name + ".png"}]}

    results = utils._wikimedia_process_response({"query": {"pages": {"1": page("a.jpg"), "2": page("b.svg")}}})
    assert [r.url for r in results] == ["https://w.org/thumb/a.jpg.png"]


def test_downscale_caps_the_longest_side_and_keeps_transparency():
    for fmt, mode in [("JPEG", "RGB"), ("PNG", "RGBA")]:
        with Image.open(utils._downscale(encode((4000, 2000), fmt, mode))) as picture:
            assert (picture.format, picture.mode, picture.size) == (fmt, mode, (docparser.MAX_FIGURE_SIDE, 800))


def test_downscale_leaves_a_small_picture_as_is():
    data = encode((800, 600), "JPEG")
    assert utils._downscale(data).getvalue() == data


@pytest.mark.parametrize("fmt, size, expected", [
    ("WEBP", (800, 600), "PNG"),
    ("WEBP", (4000, 2000), "PNG"),
    ("MPO", (800, 600), "JPEG"),
])
def test_downscale_re_encodes_formats_that_pptx_rejects(fmt, size, expected):
    with Image.open(utils._downscale(encode(size, fmt))) as picture:
        assert picture.format == expected


def test_downscale_resizes_a_16_bit_png_without_clipping():
    buf = io.BytesIO()
    Image.new("I;16", (2000, 1000), 32768).save(buf, format="PNG")
    with Image.open(utils._downscale(buf.getvalue())) as picture:
        assert (picture.size, picture.getpixel((0, 0))) == ((1600, 800), 128)


def test_downscale_decodes_a_landscape_jpeg_below_full_size(monkeypatch):
    decoded = []
    resize = Image.Image.resize

    def spy(self, *args, **kwargs):
        decoded.append(self.size)
        return resize(self, *args, **kwargs)

    monkeypatch.setattr(Image.Image, "resize", spy)
    utils._downscale(encode((4000, 2000), "JPEG"))
    assert decoded == [(2000, 1000)]


def test_full_image_overlay_is_a_transparent_shape_between_picture_and_text():
    templates = template.Templates(template.Templates.new_presentation())
    data = encode((800, 600), "JPEG")
    slide = templates.full_image(template.FullImageSlideData(image_path=io.BytesIO(data), title="T", overlay_color="#102030"))
    picture, overlay, title = list(slide.shapes)[:3]
    assert picture.image.blob == data
    assert overlay.shape_type == MSO_SHAPE_TYPE.AUTO_SHAPE and title.text_frame.text == "T"
    color = overlay.fill._xPr.find(qn("a:solidFill")).find(qn("a:srgbClr"))
    assert (color.get("val"), color.find(qn("a:alpha")).get("val")) == ("102030", "40000")
