"""Food in school: the menu by day (breakfast, snack, lunch), read from an uploaded menu, and kids' Yum / Not for me."""

import calendar_reader
import food
import tools
from tests.test_agent import text
from tests.test_web_door import door  # noqa: F401  (the running door, for the checks below)


def test_days_are_saved_tidied_and_found_by_date(tmp_list):
    saved = food.set_days({
        "2026-11-23": {"breakfast": "  Poha ", "lunch": "Rajma rice", "junk": "x"},
        "2026-11-24": {"breakfast": "Idli", "lunch": "Veg pulao"},
        "not a date": {"lunch": "x"},
        "2026-11-25": {"breakfast": "", "lunch": ""},
    }, source="menu.jpg")
    assert saved == 2
    found = food.info("2026-11-23", "2026-11-29")
    assert found["days"] == {
        "2026-11-23": {"breakfast": "Poha", "snack": "", "lunch": "Rajma rice", "note": ""},
        "2026-11-24": {"breakfast": "Idli", "snack": "", "lunch": "Veg pulao", "note": ""},
    }
    assert found["source"] == "menu.jpg" and found["updated"]


def test_saving_a_day_again_replaces_it_and_an_empty_day_clears_it(tmp_list):
    food.set_days({"2026-11-23": {"lunch": "Rajma rice"}})
    food.set_days({"2026-11-23": {"lunch": "Chole rice"}})
    assert food.info("2026-11-23", "2026-11-23")["days"]["2026-11-23"]["lunch"] == "Chole rice"
    food.set_days({"2026-11-23": {}}, clear_empty=True)
    assert food.info("2026-11-23", "2026-11-23")["days"] == {}


def test_kids_say_yum_or_not_for_me_and_grown_ups_see_it(tmp_list):
    food.set_days({"2026-11-24": {"lunch": "Rajma rice"}})
    food.vote("2026-11-24", "Aarav", "yum")
    food.vote("2026-11-24", "Aarvi", "no")
    food.vote("2026-11-24", "Aarav", "no")  # changed his mind
    assert food.info("2026-11-24", "2026-11-24")["votes"] == {"2026-11-24": {"Aarav": "no", "Aarvi": "no"}}


def test_a_vote_must_be_yum_or_no_on_a_real_date():
    import pytest
    with pytest.raises(ValueError):
        food.vote("2026-11-24", "Aarav", "meh")
    with pytest.raises(ValueError):
        food.vote("tomorrow", "Aarav", "yum")


def test_menu_by_weekday_is_put_on_the_chosen_week():
    ask = lambda messages, tools=None: text(
        '[{"day": "mon", "breakfast": "Poha", "lunch": "Rajma rice"}, {"day": "wed", "lunch": "Khichdi"},'
        ' {"date": "2026-12-01", "lunch": "Biryani"}, {"day": "funday", "lunch": "x"}]'
    )
    days = calendar_reader.read_menu(b"\x89PNG", "image/png", "menu.png", week="2026-11-23", today="2026-11-23", ask=ask)
    assert days == {
        "2026-11-23": {"breakfast": "Poha", "snack": "", "lunch": "Rajma rice", "note": ""},
        "2026-11-25": {"breakfast": "", "snack": "", "lunch": "Khichdi", "note": ""},
        "2026-12-01": {"breakfast": "", "snack": "", "lunch": "Biryani", "note": ""},
    }


def test_buddy_can_say_whats_for_lunch_and_kids_may_ask(tmp_list):
    food.set_days({"2026-11-24": {"breakfast": "Idli", "lunch": "Veg pulao"}})
    said = tools.run_tool("show_food", {"from": "2026-11-24", "to": "2026-11-24"}, {"kid": True, "sender": "Aarav"})
    assert "Idli" in said and "Veg pulao" in said
    assert "show_food" in tools.KID_TOOLS


def test_the_door_saves_shows_and_takes_votes(door):  # noqa: F811
    status, _ = door("POST", "/food", {"days": {"2026-11-24": {"lunch": "Rajma rice"}}, "source": "menu.jpg"})
    assert status == 200
    assert door("POST", "/food/vote", {"date": "2026-11-24", "kid": "Aarav", "vote": "yum"})[0] == 200
    assert door("POST", "/food/vote", {"date": "2026-11-24", "kid": "Aarav", "vote": "meh"})[0] == 400
    status, body = door("GET", "/food?from=2026-11-23&to=2026-11-29")
    assert status == 200
    assert body["days"]["2026-11-24"]["lunch"] == "Rajma rice"
    assert body["votes"] == {"2026-11-24": {"Aarav": "yum"}}


KID = {"chat_id": "app:kid:p1#4", "sender": "Aarav", "sender_id": "kid:p1", "kid": True}


def test_buddy_saves_the_school_menu_it_read_and_skips_broken_days(tmp_list):
    said = tools.run_tool("save_food", {"source": "lunch-menu.pdf", "days": [
        {"date": "2026-12-01", "lunch": "Rajma rice", "snack": "Fruit"},
        {"date": "2026-12-02", "breakfast": "Idli"},
        {"date": "Tuesday", "lunch": "x"},
        {"date": "2026-12-03"},
    ]})
    assert said.startswith("Saved.") and "Rajma rice" in said and "Idli" in said
    found = food.info("2026-12-01", "2026-12-07")
    assert sorted(found["days"]) == ["2026-12-01", "2026-12-02"] and found["source"] == "lunch-menu.pdf"


def test_saving_no_real_days_says_so(tmp_list):
    assert tools.run_tool("save_food", {"days": [{"date": "soon", "lunch": "x"}]}).startswith("Error")
    assert food.info("2000-01-01", "2100-01-01")["days"] == {}


def test_kids_cannot_change_the_school_menu(tmp_list):
    said = tools.run_tool("save_food", {"days": [{"date": "2026-12-01", "lunch": "Pizza"}]}, KID)
    assert "grown-ups" in said and food.info("2026-12-01", "2026-12-01")["days"] == {}
