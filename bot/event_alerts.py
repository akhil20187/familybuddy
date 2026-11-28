"""Notifications for what's on the family calendar.

- Birthdays and anniversaries: the whole family hears 3 days before, and again on the morning
  of the day.
- Other events: the evening before, and an hour before if they have a time. An event for
  named grown-ups goes to them; one for a kid, or for the whole family, goes to everyone.
  Weekly classes are left out (they come every week; online ones already get class_alerts).

All of these are for the family app only (Telegram is left alone). The server turns each into a
chat message and a notification for each person (see deliver.FAMILY and deliver.to_names).
Each alert is sent once; what was sent is remembered in event_alerts.json. If Buddy was off at
the time, it is sent when Buddy is back, as long as it still makes sense.
"""

from datetime import date, datetime, timedelta

import deliver
import family_calendar
import paths
import store
from class_alerts import nice_time

SENT_FILE = paths.data("event_alerts.json")
# When the morning alerts and the evening-before ones go out (24-hour clock, Buddy's own clock).
MORNING_HOUR = 8
EVENING_HOUR = 19
DAYS_BEFORE_BIRTHDAY = 3
HOUR_BEFORE = timedelta(hours=1)

ICONS = {"birthday": "🎂", "anniversary": "💍"}


def load_sent():
    saved = store.read_json(SENT_FILE, list)
    return saved if isinstance(saved, list) else []


def weekday(day):
    return day.strftime("%A ") + str(day.day) + day.strftime(" %B")


def when_text(event):
    return " at " + nice_time(event["time"]) if event.get("time") else ""


def who_text(event):
    return " (" + ", ".join(event["who"]) + ")" if event.get("who") else ""


def address_for(event):
    """Everyone, unless the event names only certain people (the server checks they're grown-ups)."""
    return deliver.to_names(event["who"]) if event.get("who") else deliver.FAMILY


def due_alerts(now):
    """Every alert that should have gone out by now: (mark, address, text)."""
    today = now.date()
    alerts = []
    # Birthdays and anniversaries: today and the next few days.
    for event in family_calendar.events_between(today.isoformat(), (today + timedelta(days=DAYS_BEFORE_BIRTHDAY)).isoformat()):
        if not event.get("kind") or now.hour < MORNING_HOUR:
            continue
        day = date.fromisoformat(event["date"])
        icon = ICONS.get(event["kind"], "")
        if day == today:
            alerts.append((event["id"] + "@" + event["date"] + "@day", deliver.FAMILY,
                           icon + " Today is " + event["title"] + "!"))
        elif (day - today).days == DAYS_BEFORE_BIRTHDAY:
            alerts.append((event["id"] + "@" + event["date"] + "@soon", deliver.FAMILY,
                           icon + " " + event["title"] + " is in " + str(DAYS_BEFORE_BIRTHDAY) + " days, on " + weekday(day) + "."))
    # Other events: tomorrow's, in the evening, and today's an hour before.
    for event in family_calendar.events_between(today.isoformat(), (today + timedelta(days=1)).isoformat()):
        if event.get("kind") or event.get("repeat") == "weekly":
            continue
        day = date.fromisoformat(event["date"])
        # A holiday over several days is mentioned once, before it starts.
        if event["date"] != family_calendar.get_event(event["id"]).get("date") and event.get("repeat") != "yearly":
            continue
        if day == today + timedelta(days=1) and now.hour >= EVENING_HOUR:
            alerts.append((event["id"] + "@" + event["date"] + "@eve", address_for(event),
                           "Tomorrow: " + event["title"] + when_text(event) + who_text(event)
                           + (" at " + event["place"] if event.get("place") else "") + "."))
        if day == today and event.get("time"):
            starts = datetime.fromisoformat(event["date"] + "T" + event["time"])
            if starts - HOUR_BEFORE <= now < starts:
                alerts.append((event["id"] + "@" + event["date"] + "@hour", address_for(event),
                               "In an hour: " + event["title"] + when_text(event) + who_text(event)
                               + (" at " + event["place"] if event.get("place") else "") + "."))
    return alerts


def send_due(now=None, send=None):
    """Send every calendar alert whose moment has come, once. Returns how many were sent."""
    now = now or datetime.now()
    sent = load_sent()
    count = 0
    for mark, address, text in due_alerts(now):
        if mark in sent:
            continue
        # Mark first, so a failure can't make it repeat every time round.
        sent.append(mark)
        store.write_json(SENT_FILE, sent[-1000:], indent=None)
        if send:
            send(address, text)
        else:
            # "In an hour" is about to start, so it comes even in someone's quiet hours.
            kind = "birthday" if mark.endswith(("@day", "@soon")) else "soon" if mark.endswith("@hour") else "event"
            deliver.send_message(address, text, kind=kind)
        count += 1
    return count
