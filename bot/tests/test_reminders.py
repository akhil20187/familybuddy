"""Automatic checks for the morning summary. No model and no Telegram involved."""

from datetime import date, datetime

import lists
import deliver
import reminders

TODAY = date(2026, 11, 15)


def test_summary_sorts_items_by_how_soon_they_are_due(tmp_list):
    lists.add_items("bills", [
        {"name": "water bill", "due": "2026-11-10"},
        {"name": "rent", "due": "2026-11-15"},
        {"name": "milk man", "due": "2026-11-16"},
        {"name": "electricity bill", "due": "2026-11-20", "fields": {"amount": "Rs 2300"}},
        {"name": "insurance", "due": "2027-03-01"},
    ])
    text = reminders.due_summary(TODAY)
    overdue, today, tomorrow, soon = (
        text.index("Overdue"), text.index("Due today"), text.index("Due tomorrow"), text.index("Coming up")
    )
    assert overdue < text.index("water bill") < today < text.index("rent") < tomorrow
    assert tomorrow < text.index("milk man") < soon < text.index("electricity bill")
    assert "amount: Rs 2300" in text
    assert "insurance" not in text  # months away, so not mentioned


def test_nothing_due_means_no_summary(tmp_list):
    lists.add_items("groceries", [{"name": "milk"}])
    lists.add_items("bills", [{"name": "insurance", "due": "2027-03-01"}])
    assert reminders.due_summary(TODAY) is None


def test_a_date_we_cannot_read_is_skipped_not_a_crash(tmp_list):
    lists.add_items("bills", [{"name": "mystery", "due": "sometime soon"}])
    assert reminders.due_summary(TODAY) is None


def test_summary_goes_out_once_a_day_after_the_set_hour(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111, 222")
    lists.add_items("bills", [{"name": "rent", "due": "2026-11-15"}])
    sent = []

    def fake_send(chat_id, text):
        sent.append(chat_id)

    too_early = datetime(2026, 11, 15, 6, 30)
    assert reminders.send_summary_if_due(too_early, send=fake_send) == 0

    morning = datetime(2026, 11, 15, 8, 5)
    # Each Telegram person, and once for the whole family in the app (the server copies it to each).
    assert reminders.send_summary_if_due(morning, send=fake_send) == 3
    assert sent == ["111", "222", "app:*family"]

    later_same_day = datetime(2026, 11, 15, 14, 0)
    assert reminders.send_summary_if_due(later_same_day, send=fake_send) == 0

    next_morning = datetime(2026, 11, 16, 9, 0)
    assert reminders.send_summary_if_due(next_morning, send=fake_send) == 3


def test_a_quiet_day_sends_nothing_but_still_counts_as_checked(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    sent = []
    morning = datetime(2026, 11, 15, 8, 5)
    assert reminders.send_summary_if_due(morning, send=lambda chat_id, text: sent.append(chat_id)) == 0
    assert sent == []


# ---- Timed reminders: "remind me at 6pm to call Ramesh" ----

NOW = datetime(2026, 11, 15, 10, 0)


def test_setting_a_reminder_saves_it_and_confirms_the_time(tmp_list):
    result = reminders.set_reminder("call Ramesh", "2026-11-15 18:00", chat_id=111, by="Asha", now=NOW)
    assert result == "Reminder 1 set for Sunday 15 November at 18:00: call Ramesh."
    assert reminders.show_reminders() == "Reminders: 1. Sunday 15 November at 18:00, call Ramesh (for Asha)."


def test_a_time_in_the_past_is_refused(tmp_list):
    result = reminders.set_reminder("call Ramesh", "2026-11-15 09:00", chat_id=111, by="Asha", now=NOW)
    assert result.startswith("Error: that time has already passed")
    assert reminders.show_reminders() == "There are no reminders set."


def test_a_time_we_cannot_read_is_refused(tmp_list):
    result = reminders.set_reminder("call Ramesh", "this evening", chat_id=111, by="Asha", now=NOW)
    assert result.startswith("Error: could not read the time")


def test_reminders_need_a_chat_to_be_sent_to(tmp_list):
    result = reminders.set_reminder("call Ramesh", "2026-11-15 18:00", chat_id=None, by="Asha", now=NOW)
    assert result.startswith("Error: reminders only work from the chat app")


def test_due_reminders_are_sent_to_the_right_chat_once(tmp_list):
    reminders.set_reminder("call Ramesh", "2026-11-15 18:00", chat_id=111, by="Asha", now=NOW)
    reminders.set_reminder("pay rent", "2026-11-16 09:00", chat_id=222, by="Ravi", now=NOW)
    sent = []

    def fake_send(chat_id, text):
        sent.append((chat_id, text))

    assert reminders.send_due_reminders(datetime(2026, 11, 15, 17, 59), send=fake_send) == 0
    assert reminders.send_due_reminders(datetime(2026, 11, 15, 18, 0), send=fake_send) == 1
    assert sent == [(111, "Reminder for Asha: call Ramesh")]
    # Already sent, so it does not go out again, and the other one is still waiting.
    assert reminders.send_due_reminders(datetime(2026, 11, 15, 18, 1), send=fake_send) == 0
    assert "pay rent" in reminders.show_reminders()


def test_a_reminder_missed_while_the_laptop_was_off_is_sent_late_and_says_so(tmp_list):
    reminders.set_reminder("call Ramesh", "2026-11-15 18:00", chat_id=111, by="Asha", now=NOW)
    sent = []
    reminders.send_due_reminders(datetime(2026, 11, 15, 21, 30), send=lambda c, t: sent.append(t))
    assert sent == ["Reminder for Asha: call Ramesh (this was due at 18:00 on Sunday 15 November)"]


def test_a_reminder_for_everyone_goes_to_the_whole_family(tmp_list):
    said = reminders.set_reminder("pay the electricity bill", "2026-11-15 18:00", chat_id="app:u1#3", by="Asha",
                                  now=NOW, everyone=True)
    assert "for everyone" in said
    assert "from Asha, for everyone" in reminders.show_reminders()
    sent = []
    reminders.send_due_reminders(datetime(2026, 11, 15, 18, 0), send=lambda c, t: sent.append((c, t)))
    assert sent == [("app:*family", "Reminder from Asha: pay the electricity bill")]


def test_a_reminder_for_everyone_set_on_telegram_also_reaches_that_chat(tmp_list):
    reminders.set_reminder("pay the bill", "2026-11-15 18:00", chat_id=111, by="Asha", now=NOW, everyone=True)
    sent = []
    reminders.send_due_reminders(datetime(2026, 11, 15, 18, 0), send=lambda c, t: sent.append(c))
    assert sent == ["app:*family", 111]


def test_reminders_are_labelled_for_notifications(tmp_list):
    reminders.set_reminder("call Ramesh", "2026-11-15 18:00", chat_id="app:u1", by="Asha", now=NOW)
    reminders.send_due_reminders(datetime(2026, 11, 15, 18, 0))
    item = deliver.outbox_since(0)[-1]
    assert (item["chat_id"], item["kind"]) == ("app:u1", "reminder")


def test_cancelling_a_reminder(tmp_list):
    reminders.set_reminder("call Ramesh", "2026-11-15 18:00", chat_id=111, by="Asha", now=NOW)
    assert reminders.cancel_reminder(1) == "Cancelled reminder 1: call Ramesh."
    assert reminders.cancel_reminder(7) == "Error: there is no reminder 7. There are no reminders set."
