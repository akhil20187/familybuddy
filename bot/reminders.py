"""The morning summary: the bot speaks first, without being asked.

Once a day, after a set hour, it looks through every list for items with
a due date that is overdue, today, tomorrow or within a week, and sends
the family a short message.

No AI is used here. Finding dates and comparing them is ordinary code,
which is cheaper and more dependable than asking the model.
"""

import paths
import json
from datetime import date, datetime, timedelta

import lists
import sharing
import store
import deliver
from deliver import sender
from telegram import allowed_ids

# Send the summary at or after this hour of the day (24-hour clock, laptop's local time).
SUMMARY_HOUR = 8
# How many days ahead "Coming up" looks.
DAYS_AHEAD = 7
# A small file remembering the last day a summary was handled,
# so restarting the program does not send it twice.
STATE_FILE = paths.data("state.json")


def read_date(text):
    """Turn '2026-11-20' into a date. Anything unreadable gives None."""
    try:
        return date.fromisoformat(str(text))
    except ValueError:
        return None


def due_summary(today, only=None):
    """Build the summary message for `today`. None if nothing is due soon.
    `only` limits it to these lists."""
    groups = {"Overdue": [], "Due today": [], "Due tomorrow": [], "Coming up": []}

    for list_name, entries in lists.load_all().items():
        if only is not None and list_name not in only:
            continue
        for item in entries:
            due = read_date(item["due"]) if item["due"] else None
            if not due:
                continue
            days_left = (due - today).days
            line = "- " + lists.label(item) + ", on " + sharing.label_of(list_name)
            if days_left < 0:
                groups["Overdue"].append(line)
            elif days_left == 0:
                groups["Due today"].append(line)
            elif days_left == 1:
                groups["Due tomorrow"].append(line)
            elif days_left <= DAYS_AHEAD:
                groups["Coming up"].append(line)

    sections = [title + ":\n" + "\n".join(lines) for title, lines in groups.items() if lines]
    if not sections:
        return None
    return "Good morning! Here is what needs attention.\n\n" + "\n\n".join(sections)


def read_state():
    """The program's small notebook of what it has already done."""
    saved = store.read_json(STATE_FILE, dict)
    return saved if isinstance(saved, dict) else {}


def update_state(**changes):
    """Change some entries in the notebook and keep the rest."""
    state = read_state()
    state.update(changes)
    store.write_json(STATE_FILE, state)


def last_handled_day():
    return read_state().get("last_summary")


def remember_handled(day):
    update_state(last_summary=day.isoformat())


def send_summary_if_due(now=None, send=sender("summary")):
    """Send today's summary if it is time and it has not gone out yet.

    Returns how many people it was sent to. The gateway calls this every
    time round its loop, so it is checked at least every 30 seconds.
    """
    now = now or datetime.now()
    today = now.date()
    if now.hour < SUMMARY_HOUR or last_handled_day() == today.isoformat():
        return 0

    # Mark today as handled even if there is nothing to say, so we do not
    # rebuild the summary every 30 seconds all day.
    remember_handled(today)

    # Family lists go to everyone on Telegram and every grown-up in the app. A list only some
    # people see goes to just them, in a summary of its own.
    by_audience = {}
    for name in lists.load_all():
        by_audience.setdefault(sharing.audience(name), set()).add(name)
    count = 0
    for address, names in by_audience.items():
        text = due_summary(today, only=names)
        if not text:
            continue
        people = allowed_ids() + [address] if address == deliver.FAMILY else [address]
        for person in people:
            send(person, text)
        count += len(people)
    return count


# ---------------------------------------------------------------------------
# Timed reminders: "remind me at 6pm to call Ramesh"
#
# Each reminder is saved with what to say, when, and which chat to say it in.
# The gateway checks for due ones every time round its loop.
# ---------------------------------------------------------------------------

REMINDERS_FILE = paths.data("reminders.json")
# A reminder sent more than this many minutes late says so (the laptop was probably off).
LATE_AFTER_MINUTES = 5


def load_reminders():
    saved = store.read_json(REMINDERS_FILE, list)
    return saved if isinstance(saved, list) else []


def save_reminders(all_reminders):
    store.write_json(REMINDERS_FILE, all_reminders)


def friendly(moment):
    """'Sunday 15 November at 18:00'"""
    return moment.strftime("%A ") + str(moment.day) + moment.strftime(" %B at %H:%M")


def set_reminder(text, when, chat_id, by, now=None, everyone=False):
    """Save a reminder. `when` is written like '2026-11-15 18:00'.

    With `everyone`, it goes to every grown-up in the family app (and still to this chat if it
    is a Telegram one); otherwise only to the chat it was set in.
    """
    now = now or datetime.now()
    if chat_id is None:
        return "Error: reminders only work from the chat app, because they need a chat to be sent to."
    try:
        moment = datetime.fromisoformat(str(when).strip())
    except ValueError:
        return "Error: could not read the time '" + str(when) + "'. Write it as YYYY-MM-DD HH:MM."
    if moment <= now:
        return "Error: that time has already passed. It is now " + friendly(now) + "."

    all_reminders = load_reminders()
    number = max([r["id"] for r in all_reminders], default=0) + 1
    all_reminders.append({
        "id": number,
        "text": str(text).strip(),
        "when": moment.isoformat(timespec="minutes"),
        "chat_id": chat_id,
        "by": by,
        **({"everyone": True} if everyone else {}),
    })
    save_reminders(all_reminders)
    return ("Reminder " + str(number) + " set for " + friendly(moment) + (" for everyone" if everyone else "")
            + ": " + str(text).strip() + ".")


def show_reminders(only_chat=None):
    """Every waiting reminder, or with `only_chat`, just that chat's own (for a kid on the family iPad)."""
    all_reminders = sorted(load_reminders(), key=lambda r: r["when"])
    if only_chat:
        all_reminders = [r for r in all_reminders if r.get("chat_id") == only_chat]
    if not all_reminders:
        return "There are no reminders set."
    parts = [
        str(r["id"]) + ". " + friendly(datetime.fromisoformat(r["when"])) + ", " + r["text"]
        + (" (from " + str(r["by"]) + ", for everyone)" if r.get("everyone") else " (for " + str(r["by"]) + ")")
        for r in all_reminders
    ]
    return "Reminders: " + "; ".join(parts) + "."


def cancel_reminder(number, only_chat=None):
    """Cancel a reminder by number; with `only_chat`, only one of that chat's own."""
    all_reminders = load_reminders()
    match = next((r for r in all_reminders if str(r["id"]) == str(number)
                  and (not only_chat or r.get("chat_id") == only_chat)), None)
    if not match:
        return "Error: there is no reminder " + str(number) + ". " + show_reminders(only_chat)
    all_reminders.remove(match)
    save_reminders(all_reminders)
    return "Cancelled reminder " + str(match["id"]) + ": " + match["text"] + "."


def send_due_reminders(now=None, send=sender("reminder")):
    """Send every reminder whose time has come, then forget it. Returns how many were sent."""
    now = now or datetime.now()
    waiting, due = [], []
    for reminder in load_reminders():
        (due if datetime.fromisoformat(reminder["when"]) <= now else waiting).append(reminder)
    if not due:
        return 0

    # Save first, so a crash while sending cannot make a reminder repeat forever.
    save_reminders(waiting)
    for reminder in due:
        moment = datetime.fromisoformat(reminder["when"])
        everyone = reminder.get("everyone")
        text = ("Reminder from " if everyone else "Reminder for ") + str(reminder["by"]) + ": " + reminder["text"]
        if now - moment > timedelta(minutes=LATE_AFTER_MINUTES):
            text += " (this was due at " + moment.strftime("%H:%M on %A ") + str(moment.day) + moment.strftime(" %B") + ")"
        if everyone:
            send(deliver.FAMILY, text)
            # A Telegram chat isn't part of the app's family, so it still hears its own reminder.
            if not deliver.is_app_chat(reminder["chat_id"]):
                send(reminder["chat_id"], text)
        else:
            send(reminder["chat_id"], text)
    return len(due)
