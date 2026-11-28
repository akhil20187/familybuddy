"""Automatic checks for the scheduled check-in, where the agent wakes itself up.

They use a pretend model, and a pretend "send" that just records what would go out.
"""

from datetime import date, datetime

import lists
import reminders
import review
from tests.test_agent import text


def recording_model(replies):
    """A pretend model that remembers what it was shown."""
    seen = []
    replies = list(replies)

    def ask(messages, tools=None):
        seen.append(messages[0]["content"])
        return replies.pop(0)

    return ask, seen


EVENING = datetime(2026, 11, 15, 19, 5)


def test_new_items_remember_the_day_they_were_added(tmp_list):
    lists.add_items("repairs", [{"name": "fix kitchen tap"}])
    assert lists.load_all()["repairs"][0]["added"] == date.today().isoformat()
    # The everyday view of an item stays simple.
    assert lists.items("repairs") == [{"name": "fix kitchen tap", "due": None, "fields": {}}]


def test_the_model_is_shown_the_lists_reminders_and_the_time(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    lists.add_items("repairs", [{"name": "fix kitchen tap"}])
    reminders.set_reminder("call Ramesh", "2026-11-16 18:00", chat_id=111, by="Asha", now=EVENING)
    ask, seen = recording_model([text("NOTHING")])

    review.check_in_if_due(EVENING, ask=ask, send=lambda chat_id, words: None)

    shown = seen[0]
    assert "fix kitchen tap" in shown and "added " + date.today().isoformat() in shown
    assert "call Ramesh" in shown
    assert "Sunday 15 November at 19:05" in shown


def test_when_the_model_says_nothing_nobody_is_messaged(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    ask, _ = recording_model([text("NOTHING")])
    sent = []
    assert review.check_in_if_due(EVENING, ask=ask, send=lambda c, w: sent.append((c, w))) == 0
    assert sent == []


def test_when_the_model_has_something_to_say_everyone_allowed_gets_it(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111,222")
    ask, _ = recording_model([text("The tap has been waiting 10 days. Shall I find a plumber?")])
    sent = []
    assert review.check_in_if_due(EVENING, ask=ask, send=lambda c, w: sent.append((c, w))) == 2
    assert sent == [
        ("111", "The tap has been waiting 10 days. Shall I find a plumber?"),
        ("222", "The tap has been waiting 10 days. Shall I find a plumber?"),
    ]


def test_it_runs_once_per_day_and_not_before_its_hour(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    ask, seen = recording_model([text("NOTHING"), text("NOTHING")])
    quiet = lambda chat_id, words: None

    review.check_in_if_due(datetime(2026, 11, 15, 14, 0), ask=ask, send=quiet)   # too early
    assert len(seen) == 0
    review.check_in_if_due(EVENING, ask=ask, send=quiet)                          # runs
    review.check_in_if_due(datetime(2026, 11, 15, 22, 0), ask=ask, send=quiet)   # already done today
    assert len(seen) == 1
    review.check_in_if_due(datetime(2026, 11, 16, 19, 30), ask=ask, send=quiet)  # next day
    assert len(seen) == 2


def test_it_is_told_what_it_already_said_so_it_does_not_nag(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    ask, seen = recording_model([text("The tap has been waiting 10 days."), text("NOTHING")])
    quiet = lambda chat_id, words: None

    review.check_in_if_due(EVENING, ask=ask, send=quiet)
    review.check_in_if_due(datetime(2026, 11, 16, 19, 5), ask=ask, send=quiet)

    assert "2026-11-15: The tap has been waiting 10 days." in seen[1]


def test_the_morning_summary_and_the_check_in_do_not_wipe_each_others_notes(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    lists.add_items("bills", [{"name": "rent", "due": "2026-11-15"}])
    ask, seen = recording_model([text("NOTHING")])
    quiet = lambda chat_id, words: None

    # One Telegram person, and the whole family in the app.
    assert reminders.send_summary_if_due(datetime(2026, 11, 15, 8, 5), send=quiet) == 2
    review.check_in_if_due(EVENING, ask=ask, send=quiet)
    # The summary must still know it already went out today.
    assert reminders.send_summary_if_due(datetime(2026, 11, 15, 20, 0), send=quiet) == 0


def test_the_unattended_check_in_cannot_change_lists_or_search_the_web(tmp_list, monkeypatch):
    # Nobody is watching a check-in, so it gets a smaller, safer set of tools.
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    offered = []

    def ask(messages, tools=None):
        offered.append({tool["name"] for tool in tools})
        return text("NOTHING")

    review.check_in(EVENING, ask=ask, send=lambda chat_id, words: None)
    assert offered[0] == {"show_lists", "show_list", "set_reminder", "show_reminders"}
