"""Food in school: what the school serves each day (breakfast, snack, lunch), and what the
kids think of it ("yum" or "no").

The menu comes from a photo or PDF the family uploads (calendar_reader.read_menu reads it,
the family checks it in the app, then set_days saves it), or is typed in the app.
It is the same for all the kids. Saved in food.json:
{"days": {"2026-11-24": {"breakfast": ..., "snack": ..., "lunch": ..., "note": ...}},
 "votes": {"2026-11-24": {"Aarav": "yum"}}, "updated": "...", "source": "menu.jpg"}
"""

import paths
import json
import re
import store
from datetime import date, datetime, timedelta

FOOD_FILE = paths.data("food.json")
MEALS = ("breakfast", "snack", "lunch")
VOTES = ("yum", "no")
MEAL_LETTERS = 300
ISO_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")


def load():
    saved = store.read_json(FOOD_FILE, dict)
    if not isinstance(saved, dict):
        saved = {}
    saved.setdefault("days", {})
    saved.setdefault("votes", {})
    return saved


def save(everything):
    store.write_json(FOOD_FILE, everything)


def is_day(text):
    """A real date written YYYY-MM-DD."""
    if not isinstance(text, str) or not ISO_DAY.fullmatch(text):
        return False
    try:
        date.fromisoformat(text)
    except ValueError:
        return False
    return True


def clean_day(given):
    """One day's food, tidied: each meal a short line. None when nothing is on it."""
    given = given if isinstance(given, dict) else {}
    # A school lunch can be a long list of dishes, so a meal gets more room than the note.
    day = {meal: " ".join(str(given.get(meal) or "").split())[:MEAL_LETTERS] for meal in MEALS}
    day["note"] = " ".join(str(given.get("note") or "").split())[:120]
    return day if any(day.values()) else None


def set_days(days, source=None, clear_empty=False):
    """Save these days' food, replacing what was there. Returns how many days were saved.
    With clear_empty, a day given with nothing on it is taken off."""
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
    if source is not None:
        everything["source"] = " ".join(str(source).split())[:120]
    save(everything)
    return saved


def vote(when, kid, how):
    """A kid says "yum" or "no" (not for me) to a day's food."""
    if not is_day(when):
        raise ValueError("date must be written YYYY-MM-DD")
    if how not in VOTES:
        raise ValueError("vote must be yum or no")
    kid = " ".join(str(kid or "").split())[:40]
    if not kid:
        raise ValueError("whose vote is it?")
    everything = load()
    everything["votes"].setdefault(when, {})[kid] = how
    save(everything)


def info(start, end):
    """The food and the kids' votes from start to end (both YYYY-MM-DD), with when and from what it was saved."""
    everything = load()
    within = lambda when: start <= when <= end
    return {
        "days": {when: day for when, day in sorted(everything["days"].items()) if within(when)},
        "votes": {when: v for when, v in sorted(everything["votes"].items()) if within(when)},
        "updated": everything.get("updated"),
        "source": everything.get("source", ""),
    }


def describe(start, end):
    """The menu as lines for Buddy."""
    days = info(start, end)["days"]
    if not days:
        return "No school food menu is saved for those days. A grown-up can upload it in the app (Today → Food in school)."
    lines = []
    for when, day in days.items():
        label = date.fromisoformat(when).strftime("%a %d %b")
        meals = ", ".join(meal + ": " + day[meal] for meal in MEALS if day[meal])
        lines.append(label + " - " + meals + (" (" + day["note"] + ")" if day["note"] else ""))
    return "School food:\n" + "\n".join(lines)


def week_dates(monday):
    """mon..sat of the week starting on this Monday, as {"mon": "YYYY-MM-DD", ...}."""
    start = date.fromisoformat(monday)
    return {name: (start + timedelta(days=i)).isoformat() for i, name in enumerate(("mon", "tue", "wed", "thu", "fri", "sat"))}
