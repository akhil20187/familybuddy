"""A note when someone adds to a list others share: "Asha added milk, eggs and 2 more to Groceries".

Adds are gathered for a couple of minutes, so a burst of items makes one note, not ten. The
note goes to everyone who sees the list except whoever added, and only as a notification (no
chat message): people turn these on in Me → Notifications (they're off to start with).
Lists nobody else sees (just me) never make a note.
"""

from datetime import datetime, timedelta
from urllib.parse import quote

import deliver
import paths
import sharing
import store

PENDING_FILE = paths.data("list_alerts.json")
GATHER = timedelta(minutes=2)
SHOW_NAMES = 3


def load():
    saved = store.read_json(PENDING_FILE, list)
    return saved if isinstance(saved, list) else []


def note_added(list_name, by_name, by_user, item_names, now=None):
    """Remember an add, to be told about once the burst is over."""
    people = sharing.people_of(list_name)
    names = [n for n in item_names if n]
    if not names or (people is not None and [p for p in people if p != by_user] == []):
        return
    now = now or datetime.now()
    pending = load()
    key = (sharing.tidy(list_name), str(by_user or by_name or ""))
    match = next((p for p in pending if (p["list"], p["who"]) == key), None)
    if match:
        match["items"] += [n for n in names if n not in match["items"]]
    else:
        pending.append({"list": key[0], "who": key[1], "by": str(by_name or "Someone"), "user": by_user,
                        "items": names, "since": now.isoformat(timespec="seconds")})
    store.write_json(PENDING_FILE, pending)


def renamed(old, new):
    """A list moved to a new name: waiting notes follow it."""
    pending = load()
    changed = False
    for entry in pending:
        if entry["list"] == old:
            entry["list"] = new
            changed = True
    if changed:
        store.write_json(PENDING_FILE, pending)


def text_for(entry):
    names = entry["items"]
    shown = ", ".join(names[:SHOW_NAMES]) if len(names) <= SHOW_NAMES else ", ".join(names[:SHOW_NAMES - 1]) + " and " + str(len(names) - SHOW_NAMES + 1) + " more"
    if len(names) <= SHOW_NAMES and len(names) > 1:
        shown = ", ".join(names[:-1]) + " and " + names[-1]
    return entry["by"] + " added " + shown + " to " + sharing.label_of(entry["list"]).capitalize() + "."


def send_due(now=None, send=None):
    """Send the notes whose burst is over. Returns how many were sent."""
    now = now or datetime.now()
    pending = load()
    ready = [p for p in pending if now - datetime.fromisoformat(p["since"]) >= GATHER]
    if not ready:
        return 0
    store.write_json(PENDING_FILE, [p for p in pending if p not in ready])
    for entry in ready:
        address = sharing.audience(entry["list"], leave_out=entry.get("user"))
        if send:
            send(address, text_for(entry))
        else:
            deliver.send_message(address, text_for(entry), kind="list", screen="/lists/" + quote(entry["list"]))
    return len(ready)
