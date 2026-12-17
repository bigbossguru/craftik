from craftik.pdf.evaluate import evaluate_document

from .conftest import CORPUS


def test_evaluate_single_document() -> None:
    cases = evaluate_document(CORPUS / "word-00-contract-times-new-roman-12.pdf")
    kinds = {c.kind for c in cases}
    assert {"date", "money", "number", "name"} <= kinds
    for case in cases:
        assert case.old != case.new
        assert 0.0 <= case.visual_diff <= 1.0
        assert case.ok == (case.error is None)
