# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
from craftik.pdf.evaluate import evaluate_document

from .conftest import CORPUS


def test_evaluate_single_document() -> None:
    cases = evaluate_document(CORPUS / "word-00-contract-times-new-roman-12.pdf")
    kinds = {c.kind for c in cases}
    assert {"date", "money", "number", "name"} <= kinds
    for case in cases:
        assert case.old != case.new
        assert case.visual_diff >= 0
        assert case.ok == (case.error is None)


def test_visual_check_sees_a_missing_word() -> None:
    import pymupdf

    from craftik.pdf.edit import _remove_text
    from craftik.pdf.evaluate import MAX_DIFF_PIXELS, visual_diff

    path = CORPUS / "word-00-contract-times-new-roman-12.pdf"
    before = pymupdf.open(path)[0]
    doc = pymupdf.open(path)
    word = doc[0].search_for("Ивана")[0]
    _remove_text(doc[0], word)
    after = pymupdf.open("pdf", doc.tobytes())[0]
    nowhere = pymupdf.Rect(0, 0, 0, 0)
    assert visual_diff(before, after, nowhere) > MAX_DIFF_PIXELS


def test_visual_check_ignores_sub_pixel_shift() -> None:
    """MuPDF positions Verdana glyphs 0.04 pt off the PDF widths; pixel snapping must
    not count as a defect (real shifts are caught by the 0.1 pt position check)."""
    import pymupdf

    from craftik.pdf.edit import replace_text
    from craftik.pdf.evaluate import MAX_DIFF_PIXELS, visual_diff
    from craftik.pdf.structure import page_spans

    pdf = (CORPUS / "chromium-04-verdana.pdf").read_bytes()
    page = pymupdf.open("pdf", pdf)[0]
    span = next(s for s in page_spans(page) if "1 333 333,32" in s.text)
    i = span.text.index("1 333 333,32")
    out, result = replace_text(pdf, 0, span.id, i, i + 12, "2 444 444,43")
    assert result.ok
    edited = pymupdf.Rect(span.char_x[i][0], span.bbox[1], span.char_x[i + 11][1], span.bbox[3])
    assert visual_diff(page, pymupdf.open("pdf", out)[0], edited) <= MAX_DIFF_PIXELS


def test_czech_values_are_found() -> None:
    from craftik.pdf.evaluate import candidates

    text = "V Praze dne 16. 12. 2026, smlouva č. 42/2026, Ing. Jan Novák, 1 234,56 Kč"
    found = {kind: (start, end, new) for kind, start, end, new in candidates(text)}
    assert set(found) == {"date", "number", "name", "money"}
    start, end, new = found["date"]
    assert text[start:end] == "16. 12. 2026" and new == "17. 12. 2026"
