"""Checks for kids' school timetables, reading one from a file, and alerts before online classes."""

from datetime import datetime

import pytest

import calendar_reader
import class_alerts
import family_calendar as cal
import timetables
import tools
from tests.test_agent import text

WEEK = {
    "mon": [
        {"start": "08:10", "end": "08:50", "name": "P1 · Maths", "detail": "Ms Rao", "kind": "subject"},
        {"start": "09:30", "end": "09:50", "name": "Breakfast", "detail": "Poha", "kind": "food"},
    ],
    "tue": [{"start": "08:10", "end": "08:50", "name": "P1 · Hindi", "kind": "subject"}],
}


# ---- Timetables ----

def test_a_timetable_is_saved_per_child_and_sorted_by_time(tmp_list):
    timetables.set_week("Aarav", {"mon": list(reversed(WEEK["mon"])), "tue": WEEK["tue"]})
    week = timetables.week("aarav")
    assert [p["name"] for p in week["mon"]] == ["P1 · Maths", "Breakfast"]
    assert week["wed"] == []


def test_bad_periods_are_refused(tmp_list):
    with pytest.raises(ValueError):
        timetables.set_week("Aarav", {"mon": [{"start": "8am", "name": "Maths"}]})
    with pytest.raises(ValueError):
        timetables.set_week("Aarav", {"mon": [{"start": "08:00", "name": " "}]})
    with pytest.raises(ValueError):
        timetables.set_week("Aarav", {"funday": []})


def test_unknown_kinds_become_other(tmp_list):
    timetables.set_week("Aarav", {"mon": [{"start": "07:50", "name": "Assembly", "kind": "weird"}]})
    assert timetables.week("Aarav")["mon"][0]["kind"] == "other"


def test_buddy_can_read_a_childs_day(tmp_list):
    timetables.set_week("Aarav", WEEK)
    said = tools.run_tool("show_timetable", {"person": "Aarav", "day": "mon"}, {})
    assert "08:10" in said and "Maths" in said and "Breakfast" in said
    assert "no timetable" in tools.run_tool("show_timetable", {"person": "Riya"}, {}).lower()


# ---- Reading a timetable from a file ----

def test_a_timetable_is_read_from_a_photo_for_review(tmp_list):
    ask = lambda messages, tools=None: text(
        'Sure: {"mon": [{"start": "08:10", "end": "08:50", "name": "Maths", "kind": "subject"},'
        ' {"start": "nonsense", "name": "Broken"}], "tue": [], "sun": [{"start": "09:00", "name": "x"}]}')
    week = calendar_reader.read_timetable(b"\x89PNG", "image/png", "tt.png", ask=ask)
    assert [p["name"] for p in week["mon"]] == ["Maths"]  # the broken period is dropped
    assert "sun" not in week
    assert timetables.week("Aarav")["mon"] == []  # nothing saved by reading


# ---- Alerts before online classes ----

def test_an_alert_goes_10_minutes_before_an_online_class_once(tmp_list):
    sent = []
    cal.add_event({"title": "Drawing", "date": "2026-11-25", "time": "17:00", "who": ["Riya"],
                   "repeat": "weekly", "link": "https://zoom.us/j/1"}, by="Asha", by_chat="app:u1")
    at = datetime(2026, 11, 25, 16, 51)
    class_alerts.send_due(now=at, send=lambda chat, words: sent.append((chat, words)))
    assert sent == [("app:u1", "Riya's Drawing starts at 5 pm. Join: https://zoom.us/j/1")]
    class_alerts.send_due(now=datetime(2026, 11, 25, 16, 55), send=lambda c, w: sent.append((c, w)))
    assert len(sent) == 1  # not twice
    class_alerts.send_due(now=datetime(2026, 12, 2, 16, 52), send=lambda c, w: sent.append((c, w)))
    assert len(sent) == 2  # next week again


def test_no_alert_too_early_too_late_or_without_a_link(tmp_list):
    sent = []
    cal.add_event({"title": "Swimming", "date": "2026-11-25", "time": "17:00", "place": "Pool"}, by="Asha", by_chat="app:u1")
    cal.add_event({"title": "Chess", "date": "2026-11-25", "time": "18:00", "link": "https://meet.google.com/x"}, by="Asha", by_chat="app:u1")
    for minute in (0, 30):
        class_alerts.send_due(now=datetime(2026, 11, 25, 17, minute), send=lambda c, w: sent.append(w))
    assert sent == []  # swimming has no link; chess is more than 10 minutes away
    class_alerts.send_due(now=datetime(2026, 11, 25, 18, 5), send=lambda c, w: sent.append(w))
    assert sent == []  # chess already started


def test_events_without_someone_to_tell_get_no_alert(tmp_list):
    sent = []
    cal.add_event({"title": "Chess", "date": "2026-11-25", "time": "18:00", "link": "https://meet.google.com/x"})
    class_alerts.send_due(now=datetime(2026, 11, 25, 17, 52), send=lambda c, w: sent.append(w))
    assert sent == []


# ---- The door pages the app uses ----
from tests.test_web_door import door  # noqa: E402,F401  (a fixture)


def test_door_timetable_pages(door, monkeypatch):
    import base64
    import web_door
    assert door("GET", "/timetable/Aarav")[1]["week"]["mon"] == []
    status, saved = door("POST", "/timetable/Aarav", {"week": WEEK})
    assert status == 200 and saved["week"]["mon"][0]["name"] == "P1 · Maths"
    assert door("GET", "/timetable/aarav")[1]["week"]["tue"][0]["name"] == "P1 · Hindi"
    assert door("POST", "/timetable/Aarav", {"week": {"mon": [{"start": "8am", "name": "x"}]}})[0] == 400
    monkeypatch.setattr(web_door, "read_timetable_with_model", lambda *a, **k: {"mon": [{"start": "08:00", "name": "Maths"}]})
    body = {"data": base64.b64encode(b"pic").decode(), "kind": "image/png", "filename": "tt.png"}
    status, got = door("POST", "/timetable/read", body)
    assert status == 200 and got["week"]["mon"][0]["name"] == "Maths"


def test_door_remembers_who_to_alert(door):
    status, added = door("POST", "/calendar/add", {"event": {"title": "Chess", "date": "2026-11-25"}, "by": "Asha", "by_chat": "app:u1"})
    assert added["event"]["added_by_chat"] == "app:u1"


def test_a_grid_pdf_is_read_exactly_without_asking_the_model(tmp_list, monkeypatch):
    import timetable_grid
    monkeypatch.setattr(timetable_grid, "from_pdf", lambda data: {"mon": [{"start": "08:00", "end": "08:20", "name": "Assembly", "kind": "other"}]})

    def never(messages, tools=None):
        raise AssertionError("the model should not be asked")

    week = calendar_reader.read_timetable(b"%PDF", "application/pdf", "tt.pdf", ask=never)
    assert week["mon"][0]["name"] == "Assembly"


def test_a_pdf_that_is_not_a_grid_falls_back_to_the_model(tmp_list, monkeypatch):
    import attachments
    import timetable_grid
    monkeypatch.setattr(timetable_grid, "from_pdf", lambda data: None)
    monkeypatch.setattr(attachments, "pdf_words", lambda data: ("Monday 8:00 Maths", 1, 1))
    ask = lambda messages, tools=None: text('{"mon": [{"start": "08:00", "name": "Maths", "kind": "subject"}]}')
    assert calendar_reader.read_timetable(b"%PDF", "application/pdf", "tt.pdf", ask=ask)["mon"][0]["name"] == "Maths"


# ---- When and from which file a timetable was saved; what to bring ----

def test_a_saved_timetable_remembers_when_and_from_which_file(tmp_list):
    timetables.set_week("Aarav", WEEK, source="Tatva 4A.pdf")
    info = timetables.info("aarav")
    assert info["source"] == "Tatva 4A.pdf" and info["updated"]
    assert info["week"]["mon"][0]["name"] == "P1 · Maths"


def test_older_saved_timetables_still_read(tmp_list):
    import json
    with open(timetables.TIMETABLE_FILE, "w") as f:
        json.dump({"aarav": {"mon": [{"start": "08:00", "name": "Maths"}]}}, f)
    assert timetables.week("Aarav")["mon"][0]["name"] == "Maths"
    assert timetables.info("Aarav")["updated"] is None


def test_a_period_can_say_what_to_bring(tmp_list):
    timetables.set_week("Aarav", {"mon": [{"start": "08:00", "name": "PE", "bring": "White PE kit"}]})
    assert timetables.week("Aarav")["mon"][0]["bring"] == "White PE kit"
    assert "White PE kit" in timetables.describe_day("Aarav", "mon")


def test_door_returns_when_and_where_from(door):
    door("POST", "/timetable/Aarav", {"week": WEEK, "source": "Tatva 4A.pdf"})
    got = door("GET", "/timetable/Aarav")[1]
    assert got["source"] == "Tatva 4A.pdf" and got["updated"] and got["week"]["mon"]
