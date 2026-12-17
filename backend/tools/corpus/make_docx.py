"""Generate DOCX documents for the text-edit corpus (then export them with word_to_pdf.ps1).

Every document contains the values the evaluation replaces: dates, sums, numbers and names.
Usage: uv run python tools/corpus/make_docx.py <out_dir> [ru|cs]
"""

import sys
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt

FONTS = [
    ("Times New Roman", 12),
    ("Times New Roman", 14),
    ("Arial", 10),
    ("Arial", 11),
    ("Calibri", 11),
    ("Calibri", 12),
    ("Cambria", 11),
    ("Courier New", 10),
]

KINDS = ["contract", "act", "invoice", "certificate", "order", "letter"]


def style(doc: Document, font: str, size: int) -> None:
    normal = doc.styles["Normal"]
    normal.font.name = font
    normal.font.size = Pt(size)
    rpr = normal.element.get_or_add_rPr()
    rpr.get_or_add_rFonts().set(
        "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}eastAsia", font
    )


def heading(doc: Document, text: str) -> None:
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run(text)
    run.bold = True


def table(doc: Document) -> None:
    rows = [
        ("№", "Наименование", "Кол-во", "Сумма, руб."),
        ("1", "Разработка документации", "1", "1 234 567,89"),
        ("2", "Consulting services", "12", "98 765,43"),
        ("3", "Сопровождение до 31.03.2027", "3", "45 000,00"),
    ]
    t = doc.add_table(rows=len(rows), cols=4)
    t.style = "Table Grid"
    for r, row in enumerate(rows):
        for c, value in enumerate(row):
            t.cell(r, c).text = value
    doc.add_paragraph("Итого к оплате: 1 378 333,32 руб. (НДС не облагается).")


def body(doc: Document, kind: str, i: int) -> None:
    titles = {
        "contract": f"ДОГОВОР № {40 + i}/2026",
        "act": f"АКТ № {40 + i} сдачи-приёмки работ",
        "invoice": f"СЧЁТ НА ОПЛАТУ № {40 + i} от 16.12.2026",
        "certificate": "СПРАВКА",
        "order": f"ПРИКАЗ № {40 + i}-к",
        "letter": "Исх. № 42/2026 от 16.12.2026",
    }
    heading(doc, titles[kind])
    doc.add_paragraph(f"г. Москва{' ' * 40}16.12.2026")
    doc.add_paragraph(
        "Общество с ограниченной ответственностью «Ромашка», именуемое в дальнейшем "
        "«Заказчик», в лице генерального директора Иванова Ивана Ивановича, действующего "
        "на основании Устава, с одной стороны, и ООО «Vector Systems», с другой стороны, "
        "составили настоящий документ о нижеследующем."
    )
    doc.add_paragraph(
        "1. Срок выполнения работ: с 01.12.2026 по 28.02.2027. Стоимость работ составляет "
        "1 234 567,89 рублей. Оплата производится в течение 10 (десяти) банковских дней."
    )
    if kind in ("contract", "act", "invoice"):
        table(doc)
    doc.add_paragraph(
        "2. The parties agree that all notices shall be delivered by 15.01.2027 "
        "to the address specified in section 7."
    )
    doc.add_paragraph("Телефон: +7 (495) 123-45-67, e-mail: info@example.ru, ИНН 7701234567.")
    doc.add_paragraph("")
    doc.add_paragraph(f"Генеральный директор{' ' * 30}И. И. Иванов")
    doc.add_paragraph(f"Главный бухгалтер{' ' * 33}П. С. Петрова")


def body_cs(doc: Document, kind: str, i: int) -> None:
    titles = {
        "contract": f"SMLOUVA O DÍLO č. {40 + i}/2026",
        "invoice": f"FAKTURA – DAŇOVÝ DOKLAD č. {40 + i}/2026",
        "certificate": "POTVRZENÍ O ZAMĚSTNÁNÍ",
        "letter": "Naše značka: č. 42/2026",
    }
    heading(doc, titles[kind])
    doc.add_paragraph(f"V Praze dne 16. 12. 2026{' ' * 30}Datum splatnosti: 16.01.2027")
    doc.add_paragraph(
        "Společnost Žluťoučký kůň s.r.o., zastoupená jednatelem panem Janem Novákem, "
        "a společnost Vector Systems a.s., zastoupená paní Petrou Svobodovou, uzavírají "
        "tuto smlouvu podle § 2586 občanského zákoníku."
    )
    doc.add_paragraph(
        "1. Termín plnění: od 01.12.2026 do 28.02.2027. Cena díla činí 1 234 567,89 Kč "
        "bez DPH. Úhrada proběhne do 14 dnů ode dne doručení faktury."
    )
    if kind in ("contract", "invoice"):
        rows = [
            ("č.", "Položka", "Množství", "Částka, Kč"),
            ("1", "Zpracování dokumentace", "1", "1 234 567,89"),
            ("2", "Consulting services", "12", "98 765,43"),
            ("3", "Údržba do 31.03.2027", "3", "45 000,00"),
        ]
        t = doc.add_table(rows=len(rows), cols=4)
        t.style = "Table Grid"
        for r, row in enumerate(rows):
            for c, value in enumerate(row):
                t.cell(r, c).text = value
        doc.add_paragraph("Celkem k úhradě: 1 378 333,32 Kč (DPH 21 %: 289 449,99 Kč).")
    doc.add_paragraph(
        "2. The parties agree that all notices shall be delivered by 15.01.2027 "
        "to the address specified in section 7."
    )
    doc.add_paragraph("Telefon: +420 224 123 456, e-mail: info@example.cz, IČO 12345678.")
    doc.add_paragraph("")
    doc.add_paragraph(f"Jednatel{' ' * 40}Ing. Jan Novák")
    doc.add_paragraph(f"Účetní{' ' * 42}Petra Svobodová")


FONTS_CS = [("Times New Roman", 12), ("Arial", 10), ("Calibri", 11), ("Cambria", 11)]
KINDS_CS = ["contract", "invoice", "certificate", "letter"]


def main(out: Path, lang: str = "ru") -> None:
    out.mkdir(parents=True, exist_ok=True)
    if lang == "cs":
        for i, ((font, size), kind) in enumerate(zip(FONTS_CS, KINDS_CS, strict=True)):
            doc = Document()
            style(doc, font, size)
            body_cs(doc, kind, i)
            slug = font.lower().replace(" ", "-")
            doc.save(out / f"word-cs-{i:02d}-{kind}-{slug}-{size}.docx")
        return
    for i in range(12):
        font, size = FONTS[i % len(FONTS)]
        kind = KINDS[i % len(KINDS)]
        doc = Document()
        style(doc, font, size)
        body(doc, kind, i)
        slug = font.lower().replace(" ", "-")
        doc.save(out / f"word-{i:02d}-{kind}-{slug}-{size}.docx")


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else "ru")
