"""A heads-up before online classes: "Riya's Drawing starts at 5 pm. Join: <link>".

Sent 10 minutes before any calendar event that has a time and a link, to the chat of
whoever added it (kids have no accounts yet, so a parent gets it). Each class on each day
is sent once; what was sent is remembered in class_alerts.json. Runs with the other
scheduled jobs (gateway.run_scheduled_jobs).
"""

import json
from datetime import datetime, timedelta

import family_calendar

SENT_FILE = "class_alerts.json"
MINUTES_BEFORE = 10


def nice_time(hhmm):
    hour, minute = (int(x) for x in hhmm.split(":"))
    return str((hour + 11) % 12 + 1) + (":" + str(minute).zfill(2) if minute else "") + (" am" if hour < 12 else " pm")


def load_sent():
    try:
        with open(SENT_FILE) as f:
            saved = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return []
    return saved if isinstance(saved, list) else []


def send_due(now=None, send=None):
    """Send every alert whose moment has come. Returns how many were sent."""
    if send is None:
        from deliver import send_message as send
    now = now or datetime.now()
    day = now.date().isoformat()
    sent = load_sent()
    count = 0
    for event in family_calendar.events_between(day, day):
        if not (event.get("time") and event.get("link") and event.get("added_by_chat")):
            continue
        starts = datetime.fromisoformat(day + "T" + event["time"])
        if not (starts - timedelta(minutes=MINUTES_BEFORE) <= now < starts):
            continue
        mark = event["id"] + "@" + day
        if mark in sent:
            continue
        who = (event["who"][0] + "'s ") if len(event.get("who") or []) == 1 else ""
        send(event["added_by_chat"], who + event["title"] + " starts at " + nice_time(event["time"]) + ". Join: " + event["link"])
        sent.append(mark)
        count += 1
    if count:
        with open(SENT_FILE, "w") as f:
            json.dump(sent[-500:], f)  # only recent ones matter
    return count
