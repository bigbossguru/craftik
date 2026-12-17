"""Remove glyphs from a page's content stream without moving the text around them.

MuPDF's redaction removes characters but does not fully compensate their advance width when
they sit inside one TJ array (how Word writes whole lines), so the rest of the line shifts.
Here every removed glyph is replaced by a TJ number of exactly its advance, so the glyphs
after it keep their positions.
"""

import io
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, field
from typing import cast

import pikepdf
from pikepdf import (
    Array,
    ContentStreamInlineImage,
    ContentStreamInstruction,
    Dictionary,
    Name,
    Operator,
    String,
)

Instruction = ContentStreamInstruction | ContentStreamInlineImage

Matrix = tuple[float, float, float, float, float, float]
IDENTITY: Matrix = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
TOLERANCE = 0.6
"""Max distance (pt) between a glyph origin and a target origin to count as the same glyph."""


class Unsupported(Exception):
    """The page uses a construct this module does not model (fonts, operators)."""


def _mul(a: Matrix, b: Matrix) -> Matrix:
    return (
        a[0] * b[0] + a[1] * b[2],
        a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2],
        a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4],
        a[4] * b[1] + a[5] * b[3] + b[5],
    )


def _translate(tx: float, ty: float) -> Matrix:
    return (1.0, 0.0, 0.0, 1.0, tx, ty)


@dataclass
class _Font:
    two_byte: bool
    widths: dict[int, float]
    default: float

    def codes(self, data: bytes) -> list[int]:
        if self.two_byte:
            return [(data[i] << 8) | data[i + 1] for i in range(0, len(data) - 1, 2)]
        return list(data)

    def encode(self, code: int) -> bytes:
        return bytes([code >> 8, code & 0xFF]) if self.two_byte else bytes([code])

    def width(self, code: int) -> float:
        return self.widths.get(code, self.default)


def _load_font(font: Dictionary) -> _Font:
    subtype = font.get("/Subtype")
    if subtype == Name.Type0:
        if font.get("/Encoding") != Name("/Identity-H"):
            raise Unsupported("Type0 font without the horizontal identity CMap")
        desc = font.DescendantFonts[0]
        widths: dict[int, float] = {}
        w = list(desc.get("/W", []))
        i = 0
        while i < len(w):
            first = int(w[i])
            if isinstance(w[i + 1], Array):
                for k, item in enumerate(w[i + 1]):
                    widths[first + k] = float(item)
                i += 2
            else:
                last, same = int(w[i + 1]), float(w[i + 2])
                if not 0 <= first <= last <= 0xFFFF:
                    raise Unsupported("CID range out of bounds in /W")
                for code in range(first, last + 1):
                    widths[code] = same
                i += 3
        return _Font(two_byte=True, widths=widths, default=float(desc.get("/DW", 1000)))
    if subtype in (Name.TrueType, Name.Type1, Name("/MMType1")):
        if "/Widths" not in font:
            raise Unsupported("simple font without /Widths (standard 14 font)")
        first = int(font.get("/FirstChar", 0))
        widths = {first + k: float(v) for k, v in enumerate(font.get("/Widths", []))}
        missing = 0.0
        if "/FontDescriptor" in font:
            missing = float(font.FontDescriptor.get("/MissingWidth", 0))
        return _Font(two_byte=False, widths=widths, default=missing)
    raise Unsupported(f"font subtype {subtype}")


@dataclass
class _State:
    ctm: Matrix = IDENTITY
    tm: Matrix = IDENTITY
    tlm: Matrix = IDENTITY
    font: _Font | None = None
    size: float = 0.0
    tc: float = 0.0
    tw: float = 0.0
    th: float = 1.0
    tl: float = 0.0
    rise: float = 0.0
    stack: list[tuple[object, ...]] = field(default_factory=list)

    # Text state parameters belong to the graphics state: q saves them, Q restores them.
    def save(self) -> None:
        self.stack.append(
            (self.ctm, self.font, self.size, self.tc, self.tw, self.th, self.tl, self.rise)
        )

    def restore(self) -> None:
        if self.stack:
            (
                self.ctm,
                self.font,
                self.size,
                self.tc,
                self.tw,
                self.th,
                self.tl,
                self.rise,
            ) = self.stack.pop()  # type: ignore[assignment]


@dataclass
class _Targets:
    points: list[tuple[float, float]]
    used: list[bool]

    def take(self, x: float, y: float) -> bool:
        for i, (tx, ty) in enumerate(self.points):
            if not self.used[i] and abs(tx - x) <= TOLERANCE and abs(ty - y) <= TOLERANCE:
                self.used[i] = True
                return True
        return False


def _show(
    items: Sequence[object],
    st: _State,
    to_page: Matrix,
    targets: _Targets,
) -> tuple[list[object], bool]:
    """Walk one text-showing array; return the rewritten array and whether it changed."""
    font = st.font
    if font is None:
        raise Unsupported("text without a font")
    out: list[object] = []
    pending = bytearray()
    changed = False

    def flush() -> None:
        if pending:
            out.append(String(bytes(pending)))
            pending.clear()

    for item in items:
        if isinstance(item, String):
            for code in font.codes(bytes(item)):
                trm = _mul(_mul((st.size * st.th, 0, 0, st.size, 0, st.rise), st.tm), st.ctm)
                x = trm[4] * to_page[0] + trm[5] * to_page[2] + to_page[4]
                y = trm[4] * to_page[1] + trm[5] * to_page[3] + to_page[5]
                w = font.width(code)
                spacing = st.tc + (st.tw if not font.two_byte and code == 32 else 0.0)
                if targets.take(x, y):
                    flush()
                    # Same advance as the glyph had: n = -(w + spacing * 1000 / size)
                    out.append(-(w + spacing * 1000 / st.size) if st.size else -w)
                    changed = True
                else:
                    pending.extend(font.encode(code))
                advance = (w / 1000 * st.size + spacing) * st.th
                st.tm = _mul(_translate(advance, 0), st.tm)
        else:
            flush()
            n = float(item)  # type: ignore[arg-type]
            out.append(item)
            st.tm = _mul(_translate(-n / 1000 * st.size * st.th, 0), st.tm)
    flush()
    return out, changed


def _instructions(
    ops: Sequence[Instruction],
    fonts: Dictionary,
    to_page: Matrix,
    targets: _Targets,
) -> Iterator[Instruction]:
    st = _State()
    cache: dict[str, _Font] = {}
    for op in ops:
        if not isinstance(op, ContentStreamInstruction):
            yield op  # inline image: kept as is
            continue
        name = str(op.operator)
        args = list(op.operands)
        if name == "q":
            st.save()
        elif name == "Q":
            st.restore()
        elif name == "cm":
            m = tuple(float(a) for a in args)
            st.ctm = _mul(m, st.ctm)  # type: ignore[arg-type]
        elif name == "BT":
            st.tm = st.tlm = IDENTITY
        elif name == "Tf":
            key = str(args[0])
            if key not in cache:
                cache[key] = _load_font(cast(Dictionary, fonts[key]))
            st.font, st.size = cache[key], float(args[1])
        elif name == "Tc":
            st.tc = float(args[0])
        elif name == "Tw":
            st.tw = float(args[0])
        elif name == "Tz":
            st.th = float(args[0]) / 100
        elif name == "TL":
            st.tl = float(args[0])
        elif name == "Ts":
            st.rise = float(args[0])
        elif name in ("Td", "TD"):
            tx, ty = float(args[0]), float(args[1])
            if name == "TD":
                st.tl = -ty
            st.tlm = _mul(_translate(tx, ty), st.tlm)
            st.tm = st.tlm
        elif name == "Tm":
            st.tlm = st.tm = tuple(float(a) for a in args)  # type: ignore[assignment]
        elif name == "T*":
            st.tlm = _mul(_translate(0, -st.tl), st.tlm)
            st.tm = st.tlm
        elif name in ("Tj", "TJ"):
            items = list(args[0]) if name == "TJ" else [args[0]]
            new, changed = _show(items, st, to_page, targets)
            if changed:
                yield ContentStreamInstruction([Array(new)], Operator("TJ"))
                continue
        elif name in ("'", '"'):
            before = targets.used.count(True)
            if name == '"':
                st.tw, st.tc = float(args[0]), float(args[1])
            st.tlm = _mul(_translate(0, -st.tl), st.tlm)
            st.tm = st.tlm
            _show([args[-1]], st, to_page, targets)
            if targets.used.count(True) != before:
                raise Unsupported(f"target glyph shown by the {name} operator")
        yield op


def remove_glyphs(
    pdf: bytes,
    page_no: int,
    origins: Sequence[tuple[float, float]],
    to_page: Matrix,
) -> bytes:
    """Remove the glyphs whose origins (page coordinates, as MuPDF reports them) are given,
    keeping every other glyph in place. to_page maps PDF user space to page coordinates.
    Raises Unsupported if the page cannot be handled or not every glyph was found."""
    try:
        return _remove(pdf, page_no, origins, to_page)
    except Unsupported:
        raise
    except Exception as error:  # malformed PDFs: never let them escape as crashes
        raise Unsupported(f"{type(error).__name__}: {error}") from error


def _remove(
    pdf: bytes,
    page_no: int,
    origins: Sequence[tuple[float, float]],
    to_page: Matrix,
) -> bytes:
    with pikepdf.open(io.BytesIO(pdf)) as doc:
        page = doc.pages[page_no]
        resources = cast(Dictionary, page.obj.get("/Resources", Dictionary()))
        fonts = cast(Dictionary, resources.get("/Font", Dictionary()))
        targets = _Targets(list(origins), [False] * len(origins))
        ops = list(_instructions(pikepdf.parse_content_stream(page), fonts, to_page, targets))
        if not all(targets.used):
            raise Unsupported("not every target glyph was found in the page content")
        page.obj.Contents = doc.make_stream(pikepdf.unparse_content_stream(ops))
        out = io.BytesIO()
        doc.save(out)
        return out.getvalue()
