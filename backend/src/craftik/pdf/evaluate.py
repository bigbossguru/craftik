# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Measure how well text replacement works on a corpus of PDFs.

For every date, sum, document number and surname found on a page, replace it with a value
of the same kind and check: the edit verified (text extracted back, nothing else changed,
nothing shifted) and the page looks the same outside the edited area.

Usage: uv run python -m craftik.pdf.evaluate DIR [DIR ...] [--report report.md]
Exit code 1 when fewer than 85 % of the cases succeed.
"""

import argparse
import re
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

import pymupdf

from craftik.pdf.edit import replace_text
from craftik.pdf.structure import Span, page_spans

TARGET = 0.85
DPI = 150
PIXEL_TOLERANCE = 48
"""Per-channel difference treated as anti-aliasing noise, not a change."""
MAX_DIFF = 0.001
"""Share of differing pixels outside the edited area still counted as "no visual defect"."""
MARGIN = 2.0

SURNAMES = {
    "Иванова": "Козлова",
    "Иванов": "Козлов",
    "Петрова": "Волкова",
    "Сидорова": "Морозова",
    "Сидоров": "Морозов",
    "Орлова": "Белова",
}
_DATE = re.compile(r"\b(\d{2})\.(\d{2})\.(\d{4})\b")
_MONEY = re.compile(r"\b\d{1,3}(?: \d{3})*,\d{2}\b")
_NUMBER = re.compile(r"№\s?\d+(?:/\d+)?")
_NAME = re.compile(r"\b(" + "|".join(sorted(SURNAMES, key=len, reverse=True)) + r")\b")


@dataclass(frozen=True)
class Case:
    file: str
    page: int
    span_id: str
    kind: str
    old: str
    new: str
    ok: bool
    font_substituted: bool
    visual_diff: float
    error: str | None


def _shift_digits(text: str) -> str:
    return "".join(str((int(c) + 1) % 10) if c.isdigit() else c for c in text)


def candidates(text: str) -> list[tuple[str, int, int, str]]:
    """(kind, start, end, replacement) for every editable value in a span's text."""
    found: list[tuple[str, int, int, str]] = []
    for m in _DATE.finditer(text):
        try:
            d = date(int(m[3]), int(m[2]), int(m[1])) + timedelta(days=1)
        except ValueError:
            continue
        found.append(("date", m.start(), m.end(), d.strftime("%d.%m.%Y")))
    for m in _MONEY.finditer(text):
        found.append(("money", m.start(), m.end(), _shift_digits(m[0])))
    for m in _NUMBER.finditer(text):
        found.append(("number", m.start(), m.end(), _shift_digits(m[0])))
    for m in _NAME.finditer(text):
        found.append(("name", m.start(), m.end(), SURNAMES[m[0]]))
    return found


def _range_rect(span: Span, start: int, end: int) -> pymupdf.Rect:
    return pymupdf.Rect(span.char_x[start][0], span.bbox[1], span.char_x[end - 1][1], span.bbox[3])


def _new_text_rect(page: pymupdf.Page, near: pymupdf.Rect, text: str) -> pymupdf.Rect:
    """Where the inserted text ended up: the span on the same line that contains it."""
    for span in page_spans(page):
        if text in span.text and abs(span.bbox[1] - near.y0) < near.height:
            i = span.text.index(text)
            return _range_rect(span, i, i + len(text))
    return near


def visual_diff(before: pymupdf.Page, after: pymupdf.Page, exclude: pymupdf.Rect) -> float:
    """Share of pixels that differ outside `exclude`."""
    a = before.get_pixmap(dpi=DPI, colorspace=pymupdf.csRGB)
    b = after.get_pixmap(dpi=DPI, colorspace=pymupdf.csRGB)
    if (a.width, a.height) != (b.width, b.height):
        return 1.0
    scale = DPI / 72
    ex0, ey0 = int((exclude.x0 - MARGIN) * scale), int((exclude.y0 - MARGIN) * scale)
    ex1, ey1 = int((exclude.x1 + MARGIN) * scale) + 1, int((exclude.y1 + MARGIN) * scale) + 1
    sa, sb, n, w = a.samples, b.samples, a.n, a.width
    differing = 0
    for i in range(0, len(sa), n):
        if (
            abs(sa[i] - sb[i]) > PIXEL_TOLERANCE
            or abs(sa[i + 1] - sb[i + 1]) > PIXEL_TOLERANCE
            or abs(sa[i + 2] - sb[i + 2]) > PIXEL_TOLERANCE
        ):
            x, y = (i // n) % w, (i // n) // w
            if not (ex0 <= x <= ex1 and ey0 <= y <= ey1):
                differing += 1
    return float(differing) / float(a.width * a.height)


def evaluate_document(path: Path) -> list[Case]:
    pdf = path.read_bytes()
    original = pymupdf.open("pdf", pdf)
    cases: list[Case] = []
    for page_no in range(original.page_count):
        page = original[page_no]
        for span in page_spans(page):
            if not span.editable:
                continue
            for kind, start, end, new in candidates(span.text):
                out, result = replace_text(pdf, page_no, span.id, start, end, new)
                diff = 1.0
                if result.ok:
                    after = pymupdf.open("pdf", out)[page_no]
                    old_rect = _range_rect(span, start, end)
                    edited = old_rect | _new_text_rect(after, old_rect, new)
                    diff = visual_diff(page, after, edited)
                error = result.error
                if error is None and diff > MAX_DIFF:
                    error = "visual_defect"
                cases.append(
                    Case(
                        file=path.name,
                        page=page_no,
                        span_id=span.id,
                        kind=kind,
                        old=span.text[start:end],
                        new=new,
                        ok=error is None,
                        font_substituted=result.font_substituted,
                        visual_diff=round(diff, 6),
                        error=error,
                    )
                )
    return cases


def _source(file: str) -> str:
    return file.split("-", 1)[0] if file.startswith(("word-", "chromium-")) else "real"


def report(cases: list[Case]) -> str:
    def rate(group: list[Case]) -> str:
        ok = sum(c.ok for c in group)
        return f"{ok}/{len(group)} ({ok / len(group):.0%})" if group else "—"

    lines = ["| Группа | Успешно | Замена шрифта |", "|---|---|---|"]
    groups: dict[str, list[Case]] = defaultdict(list)
    for c in cases:
        groups[f"источник: {_source(c.file)}"].append(c)
        groups[f"тип: {c.kind}"].append(c)
    for name in sorted(groups):
        group = groups[name]
        substituted = sum(c.font_substituted for c in group if c.ok)
        lines.append(f"| {name} | {rate(group)} | {substituted} |")
    lines.append(f"| **Всего** | **{rate(cases)}** | {sum(c.font_substituted for c in cases)} |")
    failures = [c for c in cases if not c.ok]
    if failures:
        lines += [
            "",
            "| Файл | Стр. | Тип | Было → стало | Ошибка | Diff |",
            "|---|---|---|---|---|---|",
        ]
        for c in failures:
            lines.append(
                f"| {c.file} | {c.page + 1} | {c.kind} | {c.old} → {c.new} | {c.error} "
                f"| {c.visual_diff:.4f} |"
            )
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("dirs", nargs="+", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args(argv)
    cases = [
        case
        for directory in args.dirs
        for path in sorted(directory.glob("*.pdf"))
        for case in evaluate_document(path)
    ]
    text = report(cases)
    if args.report:
        args.report.write_text(text, encoding="utf-8")
    sys.stdout.buffer.write(text.encode("utf-8"))
    share = sum(c.ok for c in cases) / len(cases) if cases else 0.0
    return 0 if share >= TARGET else 1


if __name__ == "__main__":
    raise SystemExit(main())
