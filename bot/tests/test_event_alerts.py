"""Calendar alerts: birthdays and anniversaries for the whole family, events the evening before
and an hour before, each sent once."""

from datetime import datetime

import deliver
import event_alerts
import family_calendar


def run(now):
    sent = []
    event_alerts.send_due(now, send=lambda address, text: sent.append((address, text)))
    return sent


def test_birthdays_repeat_every_year_and_29_february_falls_on_the_28th(tmp_list):
    family_calendar.add_event({"title": "Priya's birthday", "date": "2016-03-14", "kind": "birthday"})
    family_calendar.add_event({"title": "Leap baby", "date": "2024-02-29", "kind": "birthday"})
    found = family_calendar.events_between("2027-01-01", "2027-12-31")
    assert [(e["title"], e["date"]) for e in found] == [("Leap baby", "2027-02-28"), ("Priya's birthday", "2027-03-14")]
    assert family_calendar.events_between("2015-01-01", "2015-12-31") == []  # not before it began
    saved = family_calendar.load()[0]
    assert (saved["repeat"], saved["kind"]) == ("yearly", "birthday")
    assert "every year" in family_calendar.describe(saved)


def test_any_event_can_repeat_yearly(tmp_list):
    family_calendar.add_event({"title": "Pay house tax", "date": "2026-04-10", "repeat": "yearly"})
    assert [e["date"] for e in family_calendar.events_between("2026-04-01", "2027-04-30")] == ["2026-04-10", "2027-04-10"]
    assert family_calendar.load()[0]["kind"] == ""


def test_a_birthday_goes_to_everyone_3_days_before_and_on_the_day(tmp_list):
    family_calendar.add_event({"title": "Priya's birthday", "date": "2026-12-04", "kind": "birthday"})
    assert run(datetime(2026, 12, 1, 7, 0)) == []  # before the morning hour
    assert run(datetime(2026, 12, 1, 8, 0)) == [("app:*family", "🎂 Priya's birthday is in 3 days, on Friday 4 December.")]
    assert run(datetime(2026, 12, 1, 9, 0)) == []  # only once
    assert run(datetime(2026, 12, 3, 9, 0)) == []
    assert run(datetime(2026, 12, 4, 8, 30)) == [("app:*family", "🎂 Today is Priya's birthday!")]


def test_an_anniversary_comes_round_the_next_year_too(tmp_list):
    family_calendar.add_event({"title": "Mum and Dad's anniversary", "date": "2010-06-02", "kind": "anniversary"})
    assert run(datetime(2027, 6, 2, 10, 0)) == [("app:*family", "💍 Today is Mum and Dad's anniversary!")]


def test_an_event_is_mentioned_the_evening_before_and_an_hour_before(tmp_list):
    family_calendar.add_event({"title": "Sports day", "date": "2026-12-05", "time": "09:00", "who": ["Aarav"], "place": "School"})
    assert run(datetime(2026, 12, 4, 18, 0)) == []
    assert run(datetime(2026, 12, 4, 19, 0)) == [("app:*names:Aarav", "Tomorrow: Sports day at 9 am (Aarav) at School.")]
    assert run(datetime(2026, 12, 5, 7, 59)) == []
    assert run(datetime(2026, 12, 5, 8, 0)) == [("app:*names:Aarav", "In an hour: Sports day at 9 am (Aarav) at School.")]
    assert run(datetime(2026, 12, 5, 8, 30)) == []


def test_a_family_event_goes_to_everyone_and_weekly_classes_are_left_out(tmp_list):
    family_calendar.add_event({"title": "Diwali party", "date": "2026-12-05"})
    family_calendar.add_event({"title": "Swimming", "date": "2026-11-28", "time": "17:00", "repeat": "weekly"})
    assert run(datetime(2026, 12, 4, 20, 0)) == [("app:*family", "Tomorrow: Diwali party.")]
    assert run(datetime(2026, 12, 5, 16, 30)) == []


def test_a_holiday_over_several_days_is_mentioned_once_before_it_starts(tmp_list):
    family_calendar.add_event({"title": "Winter break", "date": "2026-12-20", "end_date": "2026-12-31"})
    assert run(datetime(2026, 12, 19, 19, 0)) == [("app:*family", "Tomorrow: Winter break.")]
    assert run(datetime(2026, 12, 22, 19, 0)) == []


def test_alerts_are_labelled_for_notifications(tmp_list):
    family_calendar.add_event({"title": "Priya's birthday", "date": "2026-12-04", "kind": "birthday"})
    family_calendar.add_event({"title": "PTM", "date": "2026-12-04", "time": "16:00"})
    event_alerts.send_due(datetime(2026, 12, 4, 15, 0))
    kinds = sorted((i["chat_id"], i["kind"]) for i in deliver.outbox_since(0))
    assert kinds == [("app:*family", "birthday"), ("app:*family", "event")]
