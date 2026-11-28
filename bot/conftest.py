"""Shared setup for the automatic checks."""

import os

# The checks use their own small list of MCP servers (only the practice one), so a
# server added to mcp.json later is never contacted by a check. This has to be set
# before anything loads tools.py.
os.environ["MCP_SETTINGS"] = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tests", "mcp-for-checks.json")

import pytest

# Programs downloaded from other people live in outside/. Their own checks are not ours to run.
collect_ignore = ["outside"]

import chatlog
import chat_files
import family_calendar
import lists
import people
import timetables
import approvals
import class_alerts
import event_alerts
import family_clock
import list_alerts
import sharing
import food
import meals
import memory
import reminders
import routines


@pytest.fixture
def tmp_list(tmp_path, monkeypatch):
    """Point the lists at throwaway files, so checks never touch the real ones."""
    lists_file = tmp_path / "lists.json"
    monkeypatch.setattr(lists, "LISTS_FILE", str(lists_file))
    monkeypatch.setattr(lists, "OLD_GROCERY_FILE", str(tmp_path / "groceries.json"))
    monkeypatch.setattr(lists, "META_FILE", str(tmp_path / "lists_meta.json"))
    monkeypatch.setattr(people, "PEOPLE_FILE", str(tmp_path / "people.json"))
    monkeypatch.setattr(family_calendar, "CALENDAR_FILE", str(tmp_path / "calendar.json"))
    monkeypatch.setattr(timetables, "TIMETABLE_FILE", str(tmp_path / "timetables.json"))
    monkeypatch.setattr(food, "FOOD_FILE", str(tmp_path / "food.json"))
    monkeypatch.setattr(approvals, "ALWAYS_FILE", str(tmp_path / "always_allowed.json"))
    monkeypatch.setattr(meals, "MEALS_FILE", str(tmp_path / "meals.json"))
    monkeypatch.setattr(class_alerts, "SENT_FILE", str(tmp_path / "class_alerts.json"))
    monkeypatch.setattr(event_alerts, "SENT_FILE", str(tmp_path / "event_alerts.json"))
    monkeypatch.setattr(family_clock, "CLOCK_FILE", str(tmp_path / "clock.json"))
    monkeypatch.setattr(list_alerts, "PENDING_FILE", str(tmp_path / "list_alerts.json"))
    monkeypatch.setattr(sharing, "SHARING_FILE", str(tmp_path / "list_sharing.json"))
    monkeypatch.setattr(sharing, "ACCOUNTS_FILE", str(tmp_path / "accounts.json"))
    monkeypatch.setattr(reminders, "STATE_FILE", str(tmp_path / "state.json"))
    monkeypatch.setattr(reminders, "REMINDERS_FILE", str(tmp_path / "reminders.json"))
    monkeypatch.setattr(memory, "MEMORY_FILE", str(tmp_path / "memory.json"))
    monkeypatch.setattr(memory, "OLD_FILE", str(tmp_path / "memory.md"))
    monkeypatch.setattr(routines, "ROUTINES_FILE", str(tmp_path / "routines.json"))
    monkeypatch.setattr(chatlog, "CHATS_DB", str(tmp_path / "chats.db"))
    monkeypatch.setattr(chatlog, "OLD_CHATS_FILE", str(tmp_path / "chats.json"))
    monkeypatch.setattr(chat_files, "FOLDER", str(tmp_path / "outbox_files"))
    return lists_file


@pytest.fixture
def old_grocery_file(tmp_path):
    """Where a grocery file from before many-lists would sit."""
    return tmp_path / "groceries.json"
