"""Download the open fonts used to replace text when a PDF's embedded font cannot be reused.

Files come from their official sources and are checked against pinned SHA-256 sums.
Usage: uv run python tools/fetch_fonts.py [target_dir]   (default: fonts/)

Liberation Sans / Serif / Mono match Arial / Times New Roman / Courier New metrics,
Carlito matches Calibri, Caladea matches Cambria (Latin only), DejaVu matches itself
(common in LibreOffice / report PDFs). All under SIL OFL 1.1.
"""

import hashlib
import io
import sys
import tarfile
import urllib.request
from pathlib import Path

LIBERATION_URL = (
    "https://github.com/liberationfonts/liberation-fonts/files/7261482/"
    "liberation-fonts-ttf-2.1.5.tar.gz"
)
LIBERATION_SHA256 = "7191c669bf38899f73a2094ed00f7b800553364f90e2637010a69c0e268f25d0"
DEJAVU_URL = (
    "https://github.com/dejavu-fonts/dejavu-fonts/releases/download/version_2_37/"
    "dejavu-fonts-ttf-2.37.tar.bz2"
)
DEJAVU_SHA256 = "fa9ca4d13871dd122f61258a80d01751d603b4d3ee14095d65453b4e846e17d7"
# Archive names → our `{Family}-{Style}.ttf` layout used by resolve_font.
_DEJAVU_RENAME = {
    "DejaVuSans.ttf": "DejaVuSans-Regular.ttf",
    "DejaVuSans-Bold.ttf": "DejaVuSans-Bold.ttf",
    "DejaVuSans-Oblique.ttf": "DejaVuSans-Italic.ttf",
    "DejaVuSans-BoldOblique.ttf": "DejaVuSans-BoldItalic.ttf",
    "DejaVuSerif.ttf": "DejaVuSerif-Regular.ttf",
    "DejaVuSerif-Bold.ttf": "DejaVuSerif-Bold.ttf",
    "DejaVuSerif-Italic.ttf": "DejaVuSerif-Italic.ttf",
    "DejaVuSerif-BoldItalic.ttf": "DejaVuSerif-BoldItalic.ttf",
    "DejaVuSansMono.ttf": "DejaVuSansMono-Regular.ttf",
    "DejaVuSansMono-Bold.ttf": "DejaVuSansMono-Bold.ttf",
    "DejaVuSansMono-Oblique.ttf": "DejaVuSansMono-Italic.ttf",
    "DejaVuSansMono-BoldOblique.ttf": "DejaVuSansMono-BoldItalic.ttf",
}
GOOGLE = "https://raw.githubusercontent.com/google/fonts/main/ofl"

FILES: dict[str, tuple[str, str]] = {
    "Carlito-Regular.ttf": (
        f"{GOOGLE}/carlito/Carlito-Regular.ttf",
        "f6418f708baede9789daef5d458c0f53d2a888af9820e8062934e504fedc6595",
    ),
    "Carlito-Bold.ttf": (
        f"{GOOGLE}/carlito/Carlito-Bold.ttf",
        "bb5d20f79b82599ec72983597437373a80f2d2085fa91fc144fd74e876a594db",
    ),
    "Carlito-Italic.ttf": (
        f"{GOOGLE}/carlito/Carlito-Italic.ttf",
        "0b019225e58d702bfedcbd35c21696769f8ee115cb6343f84c2f240312450d1c",
    ),
    "Carlito-BoldItalic.ttf": (
        f"{GOOGLE}/carlito/Carlito-BoldItalic.ttf",
        "b32928186c119599e03ca6a1ffc680fdcb7fac95772f4b95d989cf6cd3861517",
    ),
    "Carlito-OFL.txt": (
        f"{GOOGLE}/carlito/OFL.txt",
        "58402f82a7c332a700294988fe7554fbb0a63a8d27ccc1ee3bbc640311990a00",
    ),
    "Caladea-Regular.ttf": (
        f"{GOOGLE}/caladea/Caladea-Regular.ttf",
        "f1e899278b7b4491aba5b6a8253c4b04c050cc59b21865be5c37559a775153cd",
    ),
    "Caladea-Bold.ttf": (
        f"{GOOGLE}/caladea/Caladea-Bold.ttf",
        "ae3cb2dcbc925809dd29d2a44e9802211cab66be541bacbfc9c08c74b27c3742",
    ),
    "Caladea-Italic.ttf": (
        f"{GOOGLE}/caladea/Caladea-Italic.ttf",
        "4359a8e24f748b6447b1ff6d7a174febe70961d29f8bb8634b56dacd740a3deb",
    ),
    "Caladea-BoldItalic.ttf": (
        f"{GOOGLE}/caladea/Caladea-BoldItalic.ttf",
        "ccabaa7b7e2fdf253d2b1a5fa699dd8a3df8d835a9eb285ad82631a677eb76c0",
    ),
    "Caladea-OFL.txt": (
        f"{GOOGLE}/caladea/OFL.txt",
        "ccdab61d371d8c8683a128a92cd7d498dbdb1d37689f7cb21f1bf6b16658d213",
    ),
}


def download(url: str, sha256: str) -> bytes:
    with urllib.request.urlopen(url, timeout=60) as response:
        data: bytes = response.read()
    actual = hashlib.sha256(data).hexdigest()
    if actual != sha256:
        raise SystemExit(f"checksum mismatch for {url}: {actual}")
    return data


def _extract_liberation(target: Path, archive: bytes) -> None:
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        for member in tar.getmembers():
            name = Path(member.name).name
            if member.isfile() and (name.endswith(".ttf") or name == "LICENSE"):
                source = tar.extractfile(member)
                assert source is not None
                out = "Liberation-LICENSE.txt" if name == "LICENSE" else name
                (target / out).write_bytes(source.read())


def _extract_dejavu(target: Path, archive: bytes) -> None:
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:bz2") as tar:
        for member in tar.getmembers():
            name = Path(member.name).name
            if not member.isfile():
                continue
            if name == "LICENSE":
                source = tar.extractfile(member)
                assert source is not None
                (target / "DejaVu-LICENSE.txt").write_bytes(source.read())
            elif name in _DEJAVU_RENAME:
                source = tar.extractfile(member)
                assert source is not None
                (target / _DEJAVU_RENAME[name]).write_bytes(source.read())


def main(target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    _extract_liberation(target, download(LIBERATION_URL, LIBERATION_SHA256))
    _extract_dejavu(target, download(DEJAVU_URL, DEJAVU_SHA256))
    for name, (url, sha256) in FILES.items():
        (target / name).write_bytes(download(url, sha256))
    print(f"fonts ready in {target}")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path("fonts"))
