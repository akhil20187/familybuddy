"""Buddy's clock: the family's own time zone.

Reminders ("at 5pm"), the morning list, birthdays and the evening-before notes all go by
Buddy's clock. A server on the internet usually runs on UTC, which for a family in India is
5½ hours out. So the app tells the server the time zone of the admin's phone or computer, the
server hands it to Buddy (PUT /clock), and Buddy sets its clock to it. It is remembered in
clock.json for when Buddy restarts.

Whoever runs Buddy can still choose by hand: a TZ setting other than UTC always wins.
"""

import os
import time
from zoneinfo import ZoneInfo

import paths
import store

CLOCK_FILE = paths.data("clock.json")
# What TZ said when Buddy started, before this file changed anything.
_STARTED_WITH = os.environ.get("TZ", "").strip()


def set_by_hand():
    return _STARTED_WITH not in ("", "UTC", "Etc/UTC", "GMT")


def valid(tz):
    if not isinstance(tz, str) or not tz or len(tz) > 64 or tz.startswith("/") or ".." in tz:
        return False
    try:
        ZoneInfo(tz)
        return True
    except Exception:
        return False


def apply(tz, save=True):
    """Set Buddy's clock to the family's time zone. Returns True if it changed anything."""
    if set_by_hand() or not valid(tz):
        return False
    if os.environ.get("TZ") != tz:
        os.environ["TZ"] = tz
        time.tzset()
    if save:
        store.write_json(CLOCK_FILE, {"tz": tz})
    return True


def load_saved():
    """At start: go back to the family's time zone from last time."""
    saved = store.read_json(CLOCK_FILE, dict)
    if isinstance(saved, dict) and saved.get("tz"):
        apply(saved["tz"], save=False)
