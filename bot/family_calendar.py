"""The family calendar: school events, classes, appointments, birthdays.

Saved in calendar.json. Each event has:
    id, title, date (YYYY-MM-DD), and optionally end_date for things that span days
    time and end_time (HH:MM, 24-hour); no time means all day
    who: a list of first names; empty means the whole family
    repeat: "" or "weekly"
    place, link (for online classes), note
    added_by, source ("app", "chat" or "upload")
Like lists.py, this file knows nothing about AI.
"""

import json
import re
import uuid
from datetime import date, timedelta

CALENDAR_FILE = "calendar.json"

FIELDS = ("title", "date", "end_date", "time", "end_time", "who", "repeat", "place", "link", "note", "school", "private")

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
    try:
        with open(CALENDAR_FILE) as f:
            saved = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return []
    return saved if isinstance(saved, list) else []


def save(events):
    with open(CALENDAR_FILE, "w") as f:
        json.dump(events, f, indent=2)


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
    event["repeat"] = "weekly" if str(event.get("repeat") or "").lower() == "weekly" else ""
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


def events_between(start, end):
    """Every event happening between two dates (inclusive), with weekly ones repeated.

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
    if event.get("repeat"):
        text += " every week"
    if event.get("place"):
        text += " at " + event["place"]
    if event.get("link"):
        text += " link " + event["link"]
    return text + " [id " + event["id"] + "]"
