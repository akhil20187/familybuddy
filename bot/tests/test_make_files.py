"""Buddy makes files from what the model writes: spreadsheets, Word documents, slides, PDFs, CSV."""

import csv

import pytest
from docx import Document
from openpyxl import load_workbook
from pptx import Presentation

import deliver
import make_files
import tools

SHEET = {"sheets": [{"name": "November", "rows": [["Day", "Dinner"], ["Mon", "Dal rice"], ["Tue", 3]]}]}
DOC = {"blocks": [{"heading": "School trip"}, {"text": "Leave at 8."}, {"bullets": ["Water", "Cap"]}]}
SLIDES = {"slides": [{"title": "Our summer", "bullets": ["Beach", "Zoo"]}, {"title": "Next year", "bullets": []}]}


def test_a_spreadsheet(tmp_path):
    path, name = make_files.build("xlsx", "Meals: November", SHEET, str(tmp_path))
    assert name == "Meals November.xlsx"
    sheet = load_workbook(path)["November"]
    assert sheet["A1"].value == "Day" and sheet["B2"].value == "Dal rice" and sheet["B3"].value == 3


def test_a_csv(tmp_path):
    path, name = make_files.build("csv", "Meals", SHEET, str(tmp_path))
    assert name == "Meals.csv"
    with open(path, newline="", encoding="utf-8") as f:
        assert list(csv.reader(f))[1] == ["Mon", "Dal rice"]


def test_a_word_document(tmp_path):
    path, _ = make_files.build("docx", "Trip", DOC, str(tmp_path))
    paragraphs = [p.text for p in Document(path).paragraphs]
    assert paragraphs[0] == "School trip" and "Leave at 8." in paragraphs and "Cap" in paragraphs


def test_slides(tmp_path):
    path, _ = make_files.build("pptx", "Summer", SLIDES, str(tmp_path))
    deck = Presentation(path)
    assert len(deck.slides) == 2 and deck.slides[0].shapes.title.text == "Our summer"


def test_a_pdf(tmp_path):
    path, name = make_files.build("pdf", "Trip", DOC, str(tmp_path))
    assert name == "Trip.pdf" and open(path, "rb").read(5) == b"%PDF-"


def test_a_pdf_with_hindi_or_telugu_letters_says_plainly_it_cant(tmp_path):
    with pytest.raises(ValueError, match="Word document"):
        make_files.build("pdf", "Trip", {"blocks": [{"text": "నమస్తే"}]}, str(tmp_path))
    # Common punctuation and the rupee sign are fine.
    make_files.build("pdf", "Bill", {"blocks": [{"text": "Total — ₹500 “paid”"}]}, str(tmp_path))


def test_word_and_spreadsheets_take_any_language(tmp_path):
    path, _ = make_files.build("docx", "Hello", {"blocks": [{"text": "నమస్తే नमस्ते"}]}, str(tmp_path))
    assert "నమస్తే नमस्ते" in [p.text for p in Document(path).paragraphs]


def test_too_much_is_refused_plainly(tmp_path):
    with pytest.raises(ValueError, match="5,000 rows"):
        make_files.build("xlsx", "Big", {"sheets": [{"name": "a", "rows": [[1]] * 5001}]}, str(tmp_path))
    with pytest.raises(ValueError, match="100 slides"):
        make_files.build("pptx", "Big", {"slides": [{"title": "x"}] * 101}, str(tmp_path))
    with pytest.raises(ValueError, match="kind"):
        make_files.build("exe", "Bad", {}, str(tmp_path))


def test_make_file_lands_in_the_outbox(tmp_list):
    said = tools.run_tool("make_file", {"kind": "xlsx", "title": "Meals", "content": SHEET, "caption": "This month"},
                          {"chat_id": "app:u1#3", "sender": "Asha", "sender_id": "u1"})
    [item] = deliver.outbox_since(0)
    assert item["text"] == "This month" and item["file"]["name"] == "Meals.xlsx"
    assert "spreadsheetml" in item["file"]["mime"] and "Sent Meals.xlsx" in said


def test_kids_can_have_files_made_for_them(tmp_list):
    assert "make_file" in tools.KID_TOOLS
    tools.run_tool("make_file", {"kind": "docx", "title": "My story", "content": DOC},
                   {"chat_id": "app:kid:p1#4", "sender": "Aarav", "sender_id": "kid:p1", "kid": True})
    assert deliver.outbox_since(0)[0]["file"]["name"] == "My story.docx"


def test_text_that_looks_like_a_formula_stays_text_in_a_spreadsheet(tmp_path):
    # Words can come from a web page; "=..." must never become a live formula.
    rows = [["=HYPERLINK(\"https://evil.example\",\"click\")", "=1+1", "@SUM(A1)", "-5 apples", 7]]
    path, _ = make_files.build("xlsx", "Sheet", {"sheets": [{"name": "a", "rows": rows}]}, str(tmp_path))
    sheet = load_workbook(path)["a"]
    assert [c.data_type for c in sheet[1]][:4] == ["s", "s", "s", "s"]
    assert sheet["B1"].value == "=1+1" and sheet["E1"].value == 7
