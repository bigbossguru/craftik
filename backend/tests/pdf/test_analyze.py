# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
import pymupdf

from craftik.pdf.analyze import analyze, to_mupdf, to_pdf

from .conftest import CORPUS, FONTS


def _hello(rotation: int = 0) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), "Hello", fontsize=12)
    page.set_rotation(rotation)
    return bytes(doc.tobytes())


def test_structure_in_pdf_space() -> None:
    for rotation in (0, 90):
        page = analyze(_hello(rotation)).pages[0]
        assert (page.width, page.height, page.rotation) == (595, 842, rotation)
        span = page.spans[0]
        assert span.text == "Hello"
        assert (round(span.x), round(span.y)) == (72, 742)  # baseline, origin bottom-left
        assert len(span.char_x) == len(span.text) + 1
        assert span.bbox[1] < span.y < span.bbox[3]


def test_point_conversion_roundtrip() -> None:
    page = pymupdf.open("pdf", _hello(90))[0]
    assert tuple(round(v, 3) for v in to_mupdf(page, to_pdf(page, (72, 100)))) == (72, 100)


def test_images_and_signature_flag() -> None:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_image(
        pymupdf.Rect(100, 100, 200, 150),
        filename=str(CORPUS.parent.parent / "fixtures" / "sample.png"),
        keep_proportion=False,
    )
    widget = pymupdf.Widget()
    widget.field_type = pymupdf.PDF_WIDGET_TYPE_SIGNATURE
    widget.field_name = "Signature1"
    widget.rect = pymupdf.Rect(300, 700, 450, 750)
    page.add_widget(widget)
    structure = analyze(bytes(doc.tobytes()))
    image = structure.pages[0].images[0]
    assert [round(v) for v in image.rect] == [100, 692, 200, 742]
    assert structure.signed
    assert not analyze((CORPUS / "word-00-contract-times-new-roman-12.pdf").read_bytes()).signed
    assert FONTS.exists()


def test_page_size_is_the_visible_area() -> None:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.set_cropbox(pymupdf.Rect(50, 100, 545, 742))
    structure = analyze(bytes(doc.tobytes())).pages[0]
    assert (structure.width, structure.height) == (495, 642)
    assert [round(v) for v in structure.box] == [50, 100, 545, 742]
