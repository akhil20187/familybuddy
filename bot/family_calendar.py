"""The family calendar: school events, classes, appointments, birthdays.

Saved in calendar.json. Each event has:
    id, title, date (YYYY-MM-DD), and optionally end_date for things that span days
    time and end_time (HH:MM, 24-hour); no time means all day
    who: a list of first names; empty means the whole family
    repeat: "", "weekly" or "yearly"
    kind: "" for an ordinary event, "birthday" or "anniversary" (these always repeat yearly)
    place, link (for online classes), note
    added_by, source ("app", "chat" or "upload")
Like lists.py, this file knows nothing about AI.
"""

import paths
import json
import re
import uuid
import store
from datetime import date, timedelta

CALENDAR_FILE = paths.data("calendar.json")

FIELDS = ("title", "date", "end_date", "time", "end_time", "who", "repeat", "kind", "place", "link", "note", "school", "private")
REPEATS = ("weekly", "yearly")
KINDS = ("birthday", "anniversary")

# School event tags, as in the design (F-Timetable's School events tab).
TAGS = [
    ("Holiday", re.compile(r"holiday|vacation|break|closed|diwali|christmas|winter|summer|republic|independence", re.I)),
    ("Exam", re.compile(r"exam|test|assessment|quiz", re.I)),
    ("Due", re.compile(r"\bdue\b|submit|project|homework|assignment", re.I)),
    ("Meeting", re.compile(r"meeting|\bptm\b|parent|teacher", re.I)),
]


def tag_for(title):
    return next((name for name, words in TAGS if words.search(title)), "Event")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
# The longest stretch one look at the calendar may cover, so a weekly class is never listed thousands of times.
MAX_RANGE_DAYS = 400


def load():
    saved = store.read_json(CALENDAR_FILE, list)
    return saved if isinstance(saved, list) else []


def save(events):
    store.write_json(CALENDAR_FILE, events)


def as_day(text, what):
    text = str(text or "").strip()
    if not DATE.match(text):
        raise ValueError(what + " must be a date written YYYY-MM-DD, like 2026-11-28")
    try:
        return date.fromisoformat(text)
    except ValueError:
        raise ValueError(what + " is not a real date: " + text)


def clean(given, base=None):
    """Check and tidy an event's fields. Unknown fields are dropped."""
    event = dict(base or {})
    for key in FIELDS:
        if key in given:
            event[key] = given[key]
    event["title"] = " ".join(str(event.get("title") or "").split())[:120]
    if not event["title"]:
        raise ValueError("the event needs a title")
    as_day(event.get("date"), "date")
    if event.get("end_date"):
        if as_day(event["end_date"], "end_date") < as_day(event["date"], "date"):
            raise ValueError("end_date is before date")
    else:
        event["end_date"] = ""
    for key in ("time", "end_time"):
        value = str(event.get(key) or "").strip()
        if value and not TIME.match(value):
            raise ValueError(key + " must be HH:MM on a 24-hour clock, like 17:30")
        event[key] = value
    who = event.get("who") or []
    if isinstance(who, str):
        who = [part for part in re.split(r"[,&]| and ", who) if part.strip()]
    event["who"] = [" ".join(str(name).split())[:40] for name in who if str(name).strip()][:12]
    kind = str(event.get("kind") or "").strip().lower()
    event["kind"] = kind if kind in KINDS else ""
    repeat = str(event.get("repeat") or "").strip().lower()
    event["repeat"] = repeat if repeat in REPEATS else ""
    if event["kind"]:
        # A birthday or anniversary comes round every year, on one day.
        event["repeat"] = "yearly"
        event["end_date"] = ""
    event["school"] = bool(event.get("school"))
    # Kept from the kids: hidden on the kids' iPad and from Buddy when a kid asks (a surprise, say).
    event["private"] = bool(event.get("private"))
    event["tag"] = tag_for(event["title"]) if event["school"] else ""
    for key in ("place", "link", "note"):
        event[key] = str(event.get(key) or "").strip()[:300]
    # Only web links: a link is opened with one tap ("Join"), so nothing like "javascript:".
    if event["link"] and not re.match(r"^https?://", event["link"], re.IGNORECASE):
        raise ValueError("link must start with http:// or https://")
    return event


def add_event(given, by=None, source="app", by_chat=None):
    """Save a new event. by_chat is the chat of whoever added it, for class alerts."""
    if source == "upload":
        given = {**given, "school": True}  # anything read from a school calendar is a school event
    event = clean(given)
    events = load()
    if source == "upload":
        # The same school calendar uploaded again (or as a PDF and a photo) adds nothing new.
        same = _same_upload(event, events)
        if same is not None:
            return {**same, "duplicate": True}
    event["id"] = uuid.uuid4().hex[:10]
    event["added_by"] = str(by) if by else ""
    event["added_by_chat"] = str(by_chat) if by_chat else ""
    event["source"] = source
    events.append(event)
    save(events)
    return event


def _same_upload(event, events):
    """An event already saved with the same name, first day and people (end days read from a
    photo can differ by a day, so they don't count)."""
    title = " ".join(event["title"].lower().split())
    who = sorted(w.lower() for w in event["who"])
    return next(
        (e for e in events
         if " ".join(e["title"].lower().split()) == title and e["date"] == event["date"]
         and sorted(w.lower() for w in e.get("who", [])) == who),
        None,
    )


def change_event(event_id, changes):
    events = load()
    for i, event in enumerate(events):
        if event["id"] == event_id:
            events[i] = clean(changes, base=event)
            save(events)
            return events[i]
    raise ValueError("no event with that id")


def get_event(event_id):
    """One event as saved (a weekly one with its first day), or None."""
    return next((e for e in load() if e["id"] == event_id), None)


def remove_event(event_id):
    events = load()
    if not any(e["id"] == event_id for e in events):
        raise ValueError("no event with that id")
    save([e for e in events if e["id"] != event_id])


def on_year(day, year):
    """The same day in another year. 29 February becomes 28 February when there is none."""
    try:
        return day.replace(year=year)
    except ValueError:
        return day.replace(year=year, day=28)


def events_between(start, end):
    """Every event happening between two dates (inclusive), with weekly and yearly ones repeated.

    Each result is the event with "date" set to the day it happens on. A span (end_date)
    shows once, on its first day inside the range.
    """
    first, last = as_day(start, "from"), as_day(end, "to")
    if last < first:
        raise ValueError("'to' is before 'from'")
    if (last - first).days > MAX_RANGE_DAYS:
        raise ValueError("ask for at most " + str(MAX_RANGE_DAYS) + " days at a time")
    found = []
    for event in load():
        begins = date.fromisoformat(event["date"])
        if event.get("repeat") == "weekly":
            day = begins
            if day < first:
                day += timedelta(weeks=(first - day).days // 7)
                if day < first:
                    day += timedelta(weeks=1)
            while day <= last:
                found.append({**event, "date": day.isoformat()})
                day += timedelta(weeks=1)
            continue
        if event.get("repeat") == "yearly":
            for year in range(max(first.year, begins.year), last.year + 1):
                day = on_year(begins, year)
                if first <= day <= last and day >= begins:
                    found.append({**event, "date": day.isoformat()})
            continue
        ends = date.fromisoformat(event["end_date"]) if event.get("end_date") else begins
        if ends >= first and begins <= last:
            found.append({**event, "date": max(begins, first).isoformat()})
    return sorted(found, key=lambda e: (e["date"], e.get("time") or "", e["title"]))


def describe(event):
    """One line for Buddy: '2026-11-28 08:00 Sports day (Aarav) at School ground [id 1a2b]'."""
    parts = [event["date"]]
    if event.get("time"):
        parts.append(event["time"] + ("–" + event["end_time"] if event.get("end_time") else ""))
    parts.append(event["title"])
    text = " ".join(parts)
    if event.get("end_date"):
        text += " (until " + event["end_date"] + ")"
    if event.get("who"):
        text += " (" + ", ".join(event["who"]) + ")"
    if event.get("kind"):
        text += " (" + event["kind"] + ")"
    if event.get("repeat") == "weekly":
        text += " every week"
    elif event.get("repeat") == "yearly":
        text += " every year"
    if event.get("place"):
        text += " at " + event["place"]
    if event.get("link"):
        text += " link " + event["link"]
    return text + " [id " + event["id"] + "]"
