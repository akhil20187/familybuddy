"""Buddy's data files are saved safely: a save stopped half-way never leaves a broken file,
and a damaged file is kept and refused, never quietly treated as empty and then overwritten."""

import json
import os

import pytest

import store


def test_saving_and_reading_back(tmp_path):
    path = str(tmp_path / "lists.json")
    store.write_json(path, {"groceries": [{"name": "milk"}]})
    assert store.read_json(path, dict) == {"groceries": [{"name": "milk"}]}
    assert os.listdir(tmp_path) == ["lists.json"]  # no half-files left behind


def test_a_missing_file_gives_the_default(tmp_path):
    assert store.read_json(str(tmp_path / "nope.json"), list) == []
    assert store.read_json(str(tmp_path / "nope.json"), {"a": 1}) == {"a": 1}


def test_a_save_stopped_half_way_leaves_the_old_file_as_it_was(tmp_path, monkeypatch):
    path = str(tmp_path / "calendar.json")
    store.write_json(path, [{"title": "Sports day"}])

    def stopped(*_args, **_kwargs):
        raise KeyboardInterrupt("Buddy was stopped mid-save")

    monkeypatch.setattr(os, "fsync", stopped)
    with pytest.raises(KeyboardInterrupt):
        store.write_json(path, [{"title": "Sports day"}, {"title": "New"}])
    with open(path) as f:
        assert json.load(f) == [{"title": "Sports day"}]
    assert os.listdir(tmp_path) == ["calendar.json"]


def test_a_damaged_file_is_kept_and_refused_not_read_as_empty(tmp_path):
    path = str(tmp_path / "lists.json")
    with open(path, "w") as f:
        f.write('{"groceries": [{"name": "mi')  # cut off half-way
    with pytest.raises(store.DamagedFile) as problem:
        store.read_json(path, dict)
    assert "lists.json" in str(problem.value)
    kept = [n for n in os.listdir(tmp_path) if n.startswith("lists.json.damaged-")]
    assert len(kept) == 1
    with open(path) as f:
        assert f.read() == '{"groceries": [{"name": "mi'  # left exactly as it was


def test_an_empty_file_counts_as_damaged(tmp_path):
    path = str(tmp_path / "reminders.json")
    open(path, "w").close()
    with pytest.raises(store.DamagedFile):
        store.read_json(path, list)


def test_adding_to_a_damaged_list_never_overwrites_it(tmp_list):
    import lists
    with open(lists.LISTS_FILE, "w") as f:
        f.write('{"groceries": [{"name": "milk"')
    with pytest.raises(store.DamagedFile):
        lists.add_items("groceries", ["eggs"], by="Asha")
    with open(lists.LISTS_FILE) as f:
        assert f.read() == '{"groceries": [{"name": "milk"'


def test_every_family_file_is_saved_safely(tmp_list):
    """Each kind of family data goes through the safe save (no direct writes left)."""
    import family_calendar, food, meals, people, reminders, routines, timetables, memory, class_alerts, lists  # noqa: E401
    for module in (family_calendar, food, meals, people, reminders, routines, timetables, memory, class_alerts, lists):
        source = open(module.__file__).read()
        assert ', "w")' not in source, module.__name__ + " still writes a file directly"
