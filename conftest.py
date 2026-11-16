"""Shared setup for the automatic checks."""

import pytest

import chatlog
import lists
import memory
import reminders


@pytest.fixture
def tmp_list(tmp_path, monkeypatch):
    """Point the lists at throwaway files, so checks never touch the real ones."""
    lists_file = tmp_path / "lists.json"
    monkeypatch.setattr(lists, "LISTS_FILE", str(lists_file))
    monkeypatch.setattr(lists, "OLD_GROCERY_FILE", str(tmp_path / "groceries.json"))
    monkeypatch.setattr(reminders, "STATE_FILE", str(tmp_path / "state.json"))
    monkeypatch.setattr(reminders, "REMINDERS_FILE", str(tmp_path / "reminders.json"))
    monkeypatch.setattr(memory, "MEMORY_FILE", str(tmp_path / "memory.md"))
    monkeypatch.setattr(chatlog, "CHATS_DB", str(tmp_path / "chats.db"))
    monkeypatch.setattr(chatlog, "OLD_CHATS_FILE", str(tmp_path / "chats.json"))
    return lists_file


@pytest.fixture
def old_grocery_file(tmp_path):
    """Where a grocery file from before many-lists would sit."""
    return tmp_path / "groceries.json"
