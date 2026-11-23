"""Meals at home: what the family plans to eat each day (breakfast, lunch, dinner)."""

import meals
import tools
from tests.test_web_door import door  # noqa: F401  (the running door, for the checks below)


def test_a_plan_is_saved_tidied_and_found_by_date(tmp_list):
    assert meals.set_days({
        "2026-11-23": {"dinner": "  Dal chawal ", "breakfast": "Poha", "junk": "x"},
        "2026-11-24": {"dinner": "Paneer paratha"},
        "bad": {"dinner": "x"},
    }) == 2
    assert meals.info("2026-11-23", "2026-11-29")["days"] == {
        "2026-11-23": {"breakfast": "Poha", "lunch": "", "dinner": "Dal chawal", "note": ""},
        "2026-11-24": {"breakfast": "", "lunch": "", "dinner": "Paneer paratha", "note": ""},
    }


def test_planning_one_meal_keeps_the_others_and_an_empty_day_clears(tmp_list):
    meals.set_days({"2026-11-23": {"breakfast": "Poha", "dinner": "Dal chawal"}})
    meals.plan("2026-11-23", {"dinner": "Pasta"})
    assert meals.info("2026-11-23", "2026-11-23")["days"]["2026-11-23"]["breakfast"] == "Poha"
    assert meals.info("2026-11-23", "2026-11-23")["days"]["2026-11-23"]["dinner"] == "Pasta"
    meals.set_days({"2026-11-23": {}}, clear_empty=True)
    assert meals.info("2026-11-23", "2026-11-23")["days"] == {}


def test_buddy_plans_meals_for_grown_ups_and_kids_can_only_look(tmp_list):
    said = tools.run_tool("plan_meals", {"days": [{"date": "2026-11-25", "dinner": "Khichdi"}]}, {"sender": "Asha"})
    assert "Khichdi" in said
    assert "Khichdi" in tools.run_tool("show_meals", {"from": "2026-11-25", "to": "2026-11-25"}, {"kid": True, "sender": "Aarav"})
    assert "show_meals" in tools.KID_TOOLS and "plan_meals" not in tools.KID_TOOLS
    assert "grown-up" in tools.run_tool("plan_meals", {"days": [{"date": "2026-11-25", "dinner": "Chips"}]}, {"kid": True}).lower()


def test_the_door_saves_and_shows_the_plan(door):  # noqa: F811
    assert door("POST", "/meals", {"days": {"2026-11-24": {"dinner": "Biryani"}}})[0] == 200
    status, body = door("GET", "/meals?from=2026-11-23&to=2026-11-29")
    assert status == 200 and body["days"]["2026-11-24"]["dinner"] == "Biryani"
    assert door("GET", "/meals?from=soon&to=later")[0] == 400
