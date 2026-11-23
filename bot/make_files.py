"""Files Buddy makes for the family: spreadsheets, Word documents, slides, PDFs and CSV.

The model writes the content in a simple shape (rows for a spreadsheet, headings and
paragraphs for a document, a title and points for each slide); this file turns it into the
real file with standard Python libraries. The file then goes to the chat (deliver.send_file).

    xlsx, csv   {"sheets": [{"name": "...", "rows": [["a", "b"], ...]}]}   (csv: the first sheet)
    docx, pdf   {"blocks": [{"heading": "..."} | {"text": "..."} | {"bullets": ["...", ...]}]}
    pptx        {"slides": [{"title": "...", "bullets": ["...", ...]}]}
"""

import csv
import os
import re

KINDS = ("xlsx", "csv", "docx", "pdf", "pptx")
MOST_ROWS = 5000
MOST_SLIDES = 100
MOST_BLOCKS = 2000

# Punctuation that a PDF's built-in letters don't have, written the plain way.
PLAIN = {"—": "-", "–": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "₹": "Rs ", "•": "-", " ": " "}


def file_name(title, kind):
    words = re.sub(r"[^\w\s().-]", " ", str(title or "")).split()
    return (" ".join(words)[:80] or "Buddy's file") + "." + kind


def text(value):
    return " ".join(str("" if value is None else value).split())


def cell(value):
    """Numbers stay numbers (so a spreadsheet can add them up); everything else is text."""
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) else text(value)


def sheets_of(content):
    sheets = (content or {}).get("sheets") or []
    if not sheets:
        raise ValueError("there is nothing to put in the spreadsheet.")
    if sum(len(s.get("rows") or []) for s in sheets) > MOST_ROWS:
        raise ValueError("that's more than 5,000 rows, which is too much for one file.")
    return sheets


def blocks_of(content):
    blocks = (content or {}).get("blocks") or []
    if not blocks:
        raise ValueError("there is nothing to put in the document.")
    if len(blocks) > MOST_BLOCKS:
        raise ValueError("that's too long for one document.")
    return blocks


def build(kind, title, content, folder):
    """Make the file in `folder`. Returns (path, file name). Raises ValueError in plain words."""
    kind = str(kind or "").lower().strip(".")
    if kind not in KINDS:
        raise ValueError("Buddy can't make that kind of file. It can make xlsx, csv, docx, pdf or pptx.")
    name = file_name(title, kind)
    path = os.path.join(folder, name)
    {"xlsx": make_xlsx, "csv": make_csv, "docx": make_docx, "pdf": make_pdf, "pptx": make_pptx}[kind](
        path, text(title), content)
    return path, name


def make_xlsx(path, title, content):
    from openpyxl import Workbook

    book = Workbook()
    book.remove(book.active)
    for number, sheet in enumerate(sheets_of(content), 1):
        # A sheet's name can't have some characters and is at most 31 long.
        name = re.sub(r"[\[\]:*?/\\]", " ", text(sheet.get("name")))[:31] or f"Sheet {number}"
        page = book.create_sheet(name)
        for number_of_row, row in enumerate(sheet.get("rows") or [], 1):
            for number_of_column, value in enumerate(row or [], 1):
                box = page.cell(number_of_row, number_of_column, cell(value))
                # Words can come from a web page: "=…" (or + - @) must stay words, never a live formula.
                if isinstance(box.value, str) and box.value[:1] in "=+-@":
                    box.data_type = "s"
    book.save(path)


def make_csv(path, title, content):
    rows = sheets_of(content)[0].get("rows") or []
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        for row in rows:
            # A cell starting = + - @ could run as a formula when opened in a spreadsheet.
            writer.writerow(["'" + c if isinstance(c, str) and c[:1] in "=+-@" else c for c in map(cell, row or [])])


def make_docx(path, title, content):
    from docx import Document

    document = Document()
    for block in blocks_of(content):
        if block.get("heading"):
            document.add_heading(text(block["heading"]), level=1)
        if block.get("text"):
            document.add_paragraph(text(block["text"]))
        for point in block.get("bullets") or []:
            document.add_paragraph(text(point), style="List Bullet")
    document.save(path)


def plain_for_pdf(words):
    words = "".join(PLAIN.get(c, c) for c in text(words))
    try:
        words.encode("latin-1")
    except UnicodeEncodeError:
        raise ValueError("a PDF can't show Hindi, Telugu or other such letters yet. "
                         "Buddy can make a Word document instead.")
    return words


def make_pdf(path, title, content):
    from fpdf import FPDF

    blocks = blocks_of(content)
    pdf = FPDF()
    pdf.set_auto_page_break(True, margin=15)
    pdf.add_page()
    for block in blocks:
        if block.get("heading"):
            pdf.set_font("Helvetica", "B", 16)
            pdf.multi_cell(0, 9, plain_for_pdf(block["heading"]), new_x="LMARGIN", new_y="NEXT")
            pdf.ln(2)
        if block.get("text"):
            pdf.set_font("Helvetica", "", 11)
            pdf.multi_cell(0, 6, plain_for_pdf(block["text"]), new_x="LMARGIN", new_y="NEXT")
            pdf.ln(2)
        for point in block.get("bullets") or []:
            pdf.set_font("Helvetica", "", 11)
            pdf.multi_cell(0, 6, "-  " + plain_for_pdf(point), new_x="LMARGIN", new_y="NEXT")
    pdf.output(path)


def make_pptx(path, title, content):
    from pptx import Presentation

    slides = (content or {}).get("slides") or []
    if not slides:
        raise ValueError("there are no slides to make.")
    if len(slides) > MOST_SLIDES:
        raise ValueError("that's more than 100 slides, which is too many for one file.")
    deck = Presentation()
    for slide in slides:
        page = deck.slides.add_slide(deck.slide_layouts[1])  # a title and a box of points
        page.shapes.title.text = text(slide.get("title"))
        box = page.placeholders[1].text_frame
        points = [text(p) for p in slide.get("bullets") or []]
        box.text = points[0] if points else ""
        for point in points[1:]:
            box.add_paragraph().text = point
    deck.save(path)
