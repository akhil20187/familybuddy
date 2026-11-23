"""Each child's school timetable: the periods of each school day.

Saved in timetables.json as {"aarav": {"mon": [periods], ...}}. A period has:
    start, end (HH:MM, 24-hour; end optional), name ("P1 · Maths"), detail ("Ms Rao · bring
    Maths book"), kind ("subject", "food" or "other", which only changes its colour).
"""

import json
import re
from datetime import datetime

TIMETABLE_FILE = "timetables.json"
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat"]
TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
KINDS = ("subject", "food", "other")


def load():
    try:
        with open(TIMETABLE_FILE) as f:
            saved = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {}
    return saved if isinstance(saved, dict) else {}


def key(person):
    return " ".join(str(person or "").split()).lower()


def clean_period(given):
    start = str(given.get("start") or "").strip()
    end = str(given.get("end") or "").strip()
    if not TIME.match(start):
        raise ValueError("a period's start must be HH:MM, like 08:10")
    if end and not TIME.match(end):
        raise ValueError("a period's end must be HH:MM, like 08:50")
    name = " ".join(str(given.get("name") or "").split())[:60]
    if not name:
        raise ValueError("a period needs a name")
    kind = str(given.get("kind") or "").lower()
    return {
        "start": start,
        "end": end,
        "name": name,
        "detail": " ".join(str(given.get("detail") or "").split())[:120],
        "bring": " ".join(str(given.get("bring") or "").split())[:80],
        "kind": kind if kind in KINDS else "other",
    }


def clean_week(given, drop_broken=False):
    """A tidy {day: [periods]}, sorted by start time. Unknown days are an error (or dropped)."""
    week = {day: [] for day in DAYS}
    for day, periods in (given or {}).items():
        day = str(day).lower()[:3]
        if day not in DAYS:
            if drop_broken:
                continue
            raise ValueError("days are mon, tue, wed, thu, fri and sat")
        for period in periods if isinstance(periods, list) else []:
            try:
                week[day].append(clean_period(period if isinstance(period, dict) else {}))
            except ValueError:
                if not drop_broken:
                    raise
        week[day].sort(key=lambda p: p["start"])
    return week


def set_week(person, given, source=None):
    """Save a child's week. source is the file it came from, shown as "from Tatva 4A.pdf"."""
    if not key(person):
        raise ValueError("whose timetable?")
    week = clean_week(given)
    everyone = load()
    everyone[key(person)] = {
        "days": week,
        "updated": datetime.now().isoformat(timespec="minutes"),
        "source": " ".join(str(source or "").split())[:120],
    }
    with open(TIMETABLE_FILE, "w") as f:
        json.dump(everyone, f, indent=2)
    return week


def info(person):
    """{"week", "updated", "source"}: the week plus when it was saved and from which file."""
    saved = load().get(key(person))
    if isinstance(saved, dict) and "days" in saved:
        return {"week": clean_week(saved["days"], drop_broken=True),
                "updated": saved.get("updated"), "source": saved.get("source") or ""}
    # Saved before the date and file were kept: just the days.
    return {"week": clean_week(saved, drop_broken=True) if saved else {day: [] for day in DAYS},
            "updated": None, "source": ""}


def week(person):
    return info(person)["week"]


def has_timetable(person):
    return any(week(person).values())


def describe_day(person, day):
    periods = week(person)[day]
    if not periods:
        return day + ": no school periods saved."
    return day + ": " + "; ".join(
        p["start"] + (("–" + p["end"]) if p["end"] else "") + " " + p["name"]
        + ((" (" + p["detail"] + ")") if p["detail"] else "") + ((" — bring " + p["bring"]) if p["bring"] else "")
        for p in periods)
