"""Checks for the family people (kids without accounts) and the family calendar."""

import pytest

import family_calendar as cal
import people
import tools


# ---- People ----

def test_a_child_can_be_added_with_a_class_and_gets_a_colour(tmp_list):
    kid = people.add_person("Aarav", kind="kid", class_name="3B")
    assert (kid["name"], kid["kind"], kid["class_name"]) == ("Aarav", "kid", "3B")
    assert kid["colour"].startswith("#")
    assert people.all_people() == [kid]


def test_each_person_gets_a_different_colour(tmp_list):
    a = people.add_person("Aarav")
    r = people.add_person("Riya")
    assert a["colour"] != r["colour"]


def test_same_name_twice_is_refused(tmp_list):
    people.add_person("Riya")
    with pytest.raises(ValueError, match="already"):
        people.add_person("riya")


def test_a_person_can_be_changed_and_removed(tmp_list):
    kid = people.add_person("Aarav", class_name="3B")
    people.change_person(kid["id"], {"class_name": "4A"})
    assert people.all_people()[0]["class_name"] == "4A"
    people.remove_person(kid["id"])
    assert people.all_people() == []


# ---- Calendar ----

def test_an_event_is_saved_and_found_in_its_range(tmp_list):
    e = cal.add_event({"title": "Sports day", "date": "2026-11-28", "time": "08:00", "who": ["Aarav"]}, by="Asha")
    assert e["id"] and e["added_by"] == "Asha"
    found = cal.events_between("2026-11-23", "2026-11-30")
    assert [(x["title"], x["date"], x["time"]) for x in found] == [("Sports day", "2026-11-28", "08:00")]
    assert cal.events_between("2026-12-01", "2026-12-31") == []


def test_weekly_events_repeat_inside_the_range(tmp_list):
    cal.add_event({"title": "Drawing", "date": "2026-11-04", "time": "17:00", "who": ["Riya"], "repeat": "weekly"})
    dates = [x["date"] for x in cal.events_between("2026-11-01", "2026-11-30")]
    assert dates == ["2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25"]


def test_spans_show_on_each_day_they_cover_once(tmp_list):
    cal.add_event({"title": "Diwali holidays", "date": "2026-11-07", "end_date": "2026-11-10"})
    found = cal.events_between("2026-11-08", "2026-11-30")
    assert len(found) == 1 and found[0]["title"] == "Diwali holidays"


def test_events_come_back_in_time_order(tmp_list):
    cal.add_event({"title": "Late", "date": "2026-11-28", "time": "18:00"})
    cal.add_event({"title": "All day", "date": "2026-11-28"})
    cal.add_event({"title": "Early", "date": "2026-11-28", "time": "08:00"})
    assert [x["title"] for x in cal.events_between("2026-11-28", "2026-11-28")] == ["All day", "Early", "Late"]


def test_bad_dates_and_times_are_refused(tmp_list):
    with pytest.raises(ValueError):
        cal.add_event({"title": "x", "date": "28/11/2026"})
    with pytest.raises(ValueError):
        cal.add_event({"title": "x", "date": "2026-11-28", "time": "8pm"})
    with pytest.raises(ValueError):
        cal.add_event({"title": " ", "date": "2026-11-28"})


def test_an_event_can_be_changed_and_removed(tmp_list):
    e = cal.add_event({"title": "Dance", "date": "2026-11-28", "time": "17:00"})
    cal.change_event(e["id"], {"time": "18:00", "place": "Studio"})
    got = cal.events_between("2026-11-28", "2026-11-28")[0]
    assert (got["time"], got["place"]) == ("18:00", "Studio")
    cal.remove_event(e["id"])
    assert cal.events_between("2026-11-28", "2026-11-28") == []


def test_only_known_fields_are_kept(tmp_list):
    e = cal.add_event({"title": "x", "date": "2026-11-28", "hack": "y", "added_by": "Someone else"}, by="Asha")
    assert "hack" not in e and e["added_by"] == "Asha"


# ---- Buddy's tools ----

def test_buddy_adds_and_finds_events(tmp_list):
    said = tools.run_tool("add_event", {"title": "Drawing", "date": "2026-11-25", "time": "17:00",
                                        "who": ["Riya"], "repeat": "weekly", "link": "https://zoom.us/j/1"},
                          {"sender": "Asha"})
    assert "Drawing" in said
    found = tools.run_tool("find_events", {"from": "2026-11-23", "to": "2026-11-30"}, {})
    assert "Drawing" in found and "2026-11-25" in found
    eid = cal.events_between("2026-11-25", "2026-11-25")[0]["id"]
    tools.run_tool("change_event", {"id": eid, "time": "18:00"}, {})
    assert cal.events_between("2026-11-25", "2026-11-25")[0]["time"] == "18:00"
    tools.run_tool("remove_event", {"id": eid}, {})
    assert cal.events_between("2026-11-01", "2026-12-31") == []


def test_buddy_gets_a_plain_message_for_a_bad_date(tmp_list):
    said = tools.run_tool("add_event", {"title": "x", "date": "next friday"}, {})
    assert "YYYY-MM-DD" in said
