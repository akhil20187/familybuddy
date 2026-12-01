"""Checks for the family people (kids without accounts) and the family calendar."""

import pytest

import family_calendar as cal
import people
import tools
from tests.test_web_door import door  # noqa: F401  (a fixture)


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


# ---- The door pages the app uses ----

def test_door_people_and_calendar(door):
    status, kid = door("POST", "/people", {"name": "Aarav", "kind": "kid", "class_name": "3B"})
    assert status == 200 and kid["person"]["name"] == "Aarav"
    assert door("POST", "/people", {"name": "aarav"})[0] == 409
    assert door("GET", "/people")[1]["people"][0]["class_name"] == "3B"
    pid = kid["person"]["id"]
    assert door("POST", f"/people/{pid}/edit", {"class_name": "4A"})[0] == 200
    status, added = door("POST", "/calendar/add", {"event": {"title": "Sports day", "date": "2026-11-28", "who": ["Aarav"]}, "by": "Asha"})
    assert status == 200 and added["event"]["added_by"] == "Asha"
    assert door("POST", "/calendar/add", {"event": {"title": "x", "date": "soon"}})[0] == 400
    status, got = door("GET", "/calendar?from=2026-11-01&to=2026-11-30")
    assert [e["title"] for e in got["events"]] == ["Sports day"]
    eid = added["event"]["id"]
    assert door("POST", f"/calendar/{eid}/edit", {"changes": {"time": "08:00"}})[0] == 200
    assert door("POST", f"/calendar/{eid}/remove", {})[0] == 200
    assert door("GET", "/calendar?from=2026-11-01&to=2026-11-30")[1]["events"] == []
    assert door("POST", f"/people/{pid}/remove", {})[0] == 200
    assert door("GET", "/calendar?from=bad&to=2026-11-30")[0] == 400


def test_door_reads_an_uploaded_photo_into_events_without_saving(door, monkeypatch):
    import base64
    import web_door
    monkeypatch.setattr(web_door, "read_with_model", lambda *a, **k: [{"title": "Sports day", "date": "2026-11-28"}])
    body = {"data": base64.b64encode(b"picture").decode(), "kind": "image/png", "filename": "x.png", "who": ["Aarav"], "today": "2026-11-23"}
    status, got = door("POST", "/calendar/read", body)
    assert status == 200 and got["events"][0]["title"] == "Sports day"
    assert door("GET", "/calendar?from=2026-11-01&to=2026-11-30")[1]["events"] == []


def test_door_refuses_an_unreadable_upload(door):
    import base64
    body = {"data": base64.b64encode(b"doc").decode(), "kind": "application/msword", "filename": "x.doc", "who": [], "today": "2026-11-23"}
    status, got = door("POST", "/calendar/read", body)
    assert status == 422 and "PDF or a photo" in got["error"]


def test_a_huge_date_range_is_refused(tmp_list):
    cal.add_event({"title": "Drawing", "date": "2026-11-04", "repeat": "weekly"})
    with pytest.raises(ValueError, match="at most"):
        cal.events_between("2026-01-01", "9999-12-31")
    with pytest.raises(ValueError):
        cal.events_between("2026-12-01", "2026-11-01")


def test_only_web_links_are_kept(tmp_list):
    with pytest.raises(ValueError, match="http"):
        cal.add_event({"title": "x", "date": "2026-11-28", "link": "javascript:alert(1)"})
    ok = cal.add_event({"title": "x", "date": "2026-11-28", "link": "https://zoom.us/j/1"})
    assert ok["link"] == "https://zoom.us/j/1"


def test_a_bad_link_from_an_upload_is_dropped_not_the_event(tmp_list):
    import calendar_reader
    from tests.test_agent import text
    ask = lambda messages, tools=None: text('[{"title": "Class", "date": "2026-12-01", "link": "javascript:alert(1)"}]')
    found = calendar_reader.read_events(b"\x89PNG", "image/png", "x.png", for_whom=[], today="2026-11-23", ask=ask)
    assert [(e["title"], e["link"]) for e in found] == [("Class", "")]


# ---- School events and opening one event ----

def test_uploaded_school_events_are_marked_school_with_a_tag(tmp_list):
    e = cal.add_event({"title": "Winter holidays", "date": "2026-12-24", "end_date": "2027-01-01"}, source="upload")
    assert e["school"] is True and e["tag"] == "Holiday"
    exam = cal.add_event({"title": "Unit test 2", "date": "2026-12-10", "school": True})
    assert exam["school"] is True and exam["tag"] == "Exam"
    home = cal.add_event({"title": "Dentist", "date": "2026-12-03"})
    assert home["school"] is False


def test_one_event_can_be_fetched_by_id(tmp_list, door):
    e = cal.add_event({"title": "Drawing", "date": "2026-11-04", "repeat": "weekly"})
    assert cal.get_event(e["id"])["date"] == "2026-11-04"  # the first day, not a later week
    assert door("GET", f"/calendar/{e['id']}")[1]["event"]["title"] == "Drawing"
    assert door("GET", "/calendar/ffffffff")[0] == 404


# ---- The same school calendar uploaded twice ----

def test_uploading_the_same_event_again_keeps_the_first_and_says_so(tmp_list, door):
    first = cal.add_event({"title": "Diwali - Holiday", "date": "2026-11-08", "who": ["Aarav"]}, source="upload")
    again = cal.add_event({"title": "diwali - holiday ", "date": "2026-11-08", "end_date": "2026-11-09", "who": ["Aarav"]}, source="upload")
    assert again["id"] == first["id"] and again.get("duplicate") is True
    assert len(cal.load()) == 1
    status, body = door("POST", "/calendar/add", {"event": {"title": "Diwali - Holiday", "date": "2026-11-08", "who": ["Aarav"]}, "source": "upload"})
    assert status == 200 and body["duplicate"] is True and len(cal.load()) == 1


def test_same_title_on_another_day_or_for_another_child_is_a_new_event(tmp_list):
    cal.add_event({"title": "PTM", "date": "2026-11-28", "who": ["Aarav"]}, source="upload")
    cal.add_event({"title": "PTM", "date": "2026-12-05", "who": ["Aarav"]}, source="upload")
    cal.add_event({"title": "PTM", "date": "2026-11-28", "who": ["Aarvi"]}, source="upload")
    assert len(cal.load()) == 3


def test_an_event_can_be_kept_from_the_kids(tmp_list):
    e = cal.add_event({"title": "Birthday surprise", "date": "2026-12-01", "private": True})
    assert e["private"] is True
    assert cal.add_event({"title": "Dinner", "date": "2026-12-01"})["private"] is False
    changed = cal.change_event(e["id"], {"private": False})
    assert changed["private"] is False


def test_door_gives_every_event_as_saved_for_the_phone_calendar(door):
    door("POST", "/calendar/add", {"event": {"title": "Swim class", "date": "2026-01-05", "time": "17:00", "repeat": "weekly"}})
    door("POST", "/calendar/add", {"event": {"title": "Sports day", "date": "2026-11-28"}})
    status, got = door("GET", "/calendar/all")
    assert status == 200
    # The weekly class comes once, with its first day, not once a week.
    assert [(e["title"], e["date"], e["repeat"]) for e in got["events"]] == [
        ("Swim class", "2026-01-05", "weekly"), ("Sports day", "2026-11-28", "")]
