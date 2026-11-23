"""Checks for reading a school calendar PDF or photo into events to review. Uses a pretend model."""

import pytest

import attachments
import calendar_reader
import family_calendar
from tests.test_agent import text

PHOTO = b"\x89PNG fake picture bytes"


def answering(words):
    seen = {}

    def ask(messages, tools=None):
        seen["messages"] = messages
        seen["tools"] = tools
        return text(words)

    ask.seen = seen
    return ask


def test_found_events_come_back_for_review_and_nothing_is_saved(tmp_list):
    ask = answering('Here you go:\n[{"title": "Sports day", "date": "2026-11-28", "time": "08:00", "note": "white kit"},'
                    ' {"title": "Diwali holidays", "date": "2026-10-28", "end_date": "2026-11-02"}]\nHope that helps!')
    found = calendar_reader.read_events(PHOTO, "image/png", "school.png", for_whom=["Aarav"], today="2026-11-23", ask=ask)
    assert [(e["title"], e["date"], e["who"]) for e in found] == [
        ("Sports day", "2026-11-28", ["Aarav"]),
        ("Diwali holidays", "2026-10-28", ["Aarav"]),
    ]
    assert found[1]["end_date"] == "2026-11-02"
    assert family_calendar.load() == []


def test_the_model_gets_the_picture_no_tools_and_todays_date(tmp_list):
    ask = answering("[]")
    calendar_reader.read_events(PHOTO, "image/png", "x.png", for_whom=[], today="2026-11-23", ask=ask)
    content = ask.seen["messages"][-1]["content"]
    assert any(piece.get("type") == "image" for piece in content)
    assert "2026-11-23" in content[0]["text"]
    assert not ask.seen["tools"]


def test_broken_items_are_dropped_not_fatal(tmp_list):
    ask = answering('[{"title": "Good", "date": "2026-12-01"}, {"title": "", "date": "2026-12-02"},'
                    ' {"title": "Bad date", "date": "1st Dec"}, "nonsense"]')
    found = calendar_reader.read_events(PHOTO, "image/png", "x.png", for_whom=[], today="2026-11-23", ask=ask)
    assert [e["title"] for e in found] == ["Good"]


def test_a_reply_with_no_list_means_nothing_found(tmp_list):
    ask = answering("I could not read this picture, sorry.")
    assert calendar_reader.read_events(PHOTO, "image/png", "x.png", for_whom=[], today="2026-11-23", ask=ask) == []


def test_other_file_kinds_are_refused(tmp_list):
    with pytest.raises(attachments.Unreadable):
        calendar_reader.read_events(b"x", "application/msword", "x.doc", for_whom=[], today="2026-11-23", ask=answering("[]"))


def test_too_big_is_refused(tmp_list):
    with pytest.raises(attachments.Unreadable):
        calendar_reader.read_events(b"x" * (attachments.MAX_FILE_BYTES + 1), "image/png", "x.png",
                                    for_whom=[], today="2026-11-23", ask=answering("[]"))
