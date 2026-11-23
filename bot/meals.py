"""Meals at home: what the family plans to eat each day (breakfast, lunch, dinner).

Planned in the app (Today → Meals at home) or by asking Buddy ("plan dinners for next week").
Saved in meals.json: {"days": {"2026-11-24": {"breakfast": ..., "lunch": ..., "dinner": ..., "note": ...}}}
"""

import json
from datetime import date, datetime

from food import is_day

MEALS_FILE = "meals.json"
MEALS = ("breakfast", "lunch", "dinner")


def load():
    try:
        with open(MEALS_FILE) as f:
            saved = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        saved = {}
    if not isinstance(saved, dict):
        saved = {}
    saved.setdefault("days", {})
    return saved


def save(everything):
    with open(MEALS_FILE, "w") as f:
        json.dump(everything, f, indent=2)


def clean_day(given):
    """One day's meals, tidied: each a short line. None when nothing is planned."""
    given = given if isinstance(given, dict) else {}
    day = {meal: " ".join(str(given.get(meal) or "").split())[:120] for meal in MEALS}
    day["note"] = " ".join(str(given.get("note") or "").split())[:120]
    return day if any(day.values()) else None


def set_days(days, clear_empty=False):
    """Save these days' plans, replacing what was there. Returns how many days were saved.
    With clear_empty, a day given with nothing planned is taken off."""
    everything = load()
    saved = 0
    for when, given in (days or {}).items():
        if not is_day(when):
            continue
        day = clean_day(given)
        if day:
            everything["days"][when] = day
            saved += 1
        elif clear_empty:
            everything["days"].pop(when, None)
    everything["updated"] = datetime.now().isoformat(timespec="minutes")
    save(everything)
    return saved


def plan(when, given):
    """Plan some meals on one day, keeping the meals not mentioned."""
    if not is_day(when):
        raise ValueError("date must be written YYYY-MM-DD")
    current = load()["days"].get(when, {})
    merged = {**current, **{k: v for k, v in (given or {}).items() if k in MEALS + ("note",) and v is not None}}
    set_days({when: merged})
    return load()["days"].get(when)


def info(start, end):
    everything = load()
    return {
        "days": {when: day for when, day in sorted(everything["days"].items()) if start <= when <= end},
        "updated": everything.get("updated"),
    }


def describe(start, end):
    """The plan as lines for Buddy."""
    days = info(start, end)["days"]
    if not days:
        return "No meals are planned for those days yet."
    lines = []
    for when, day in days.items():
        label = date.fromisoformat(when).strftime("%a %d %b")
        lines.append(label + " - " + ", ".join(meal + ": " + day[meal] for meal in MEALS if day[meal])
                     + (" (" + day["note"] + ")" if day["note"] else ""))
    return "Meals at home:\n" + "\n".join(lines)
