"""Make "scanned" PDFs: pages rendered to grey images, no text layer.

Usage: uv run python tools/corpus/make_scan.py <corpus_dir>
"""

import sys
from pathlib import Path

import pymupdf

SOURCES = ["word-00-contract-times-new-roman-12.pdf", "chromium-00-arial.pdf"]


def main(corpus: Path) -> None:
    for i, name in enumerate(SOURCES):
        source = pymupdf.open(corpus / name)
        scan = pymupdf.open()
        for page in source:
            pix = page.get_pixmap(dpi=150, colorspace=pymupdf.csGRAY)
            out = scan.new_page(width=page.rect.width, height=page.rect.height)
            out.insert_image(out.rect, stream=pix.tobytes("jpeg", jpg_quality=70))
        scan.save(corpus / f"scan-{i:02d}.pdf", garbage=4, deflate=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
