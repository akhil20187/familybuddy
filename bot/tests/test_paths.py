"""On a server, Buddy's data files live on a separate disk (BUDDY_DATA_DIR), not next to its code."""

import importlib
import os

import paths


def test_data_files_go_in_the_data_folder_when_one_is_set(monkeypatch, tmp_path):
    monkeypatch.setenv("BUDDY_DATA_DIR", str(tmp_path))
    importlib.reload(paths)
    assert paths.data("lists.json") == os.path.join(str(tmp_path), "lists.json")
    monkeypatch.delenv("BUDDY_DATA_DIR")
    importlib.reload(paths)
    assert paths.data("lists.json") == "lists.json"  # on the laptop: next to the code, as before


def test_every_data_file_is_named_through_the_data_folder():
    import approvals, chatlog, class_alerts, family_calendar, food, lists, meals, memory, people, reminders, routines, timetables  # noqa: E401
    for module in (approvals, chatlog, class_alerts, family_calendar, food, lists, meals, memory, people, reminders, routines, timetables):
        source = open(module.__file__).read()
        assert "paths.data(" in source, module.__name__ + " names a data file without the data folder"


def test_the_door_can_listen_beyond_this_computer_when_told(monkeypatch):
    import web_door
    monkeypatch.setenv("WORKER_HOST", "::")
    assert web_door.listen_host() == "::"
    monkeypatch.delenv("WORKER_HOST")
    assert web_door.listen_host() == "127.0.0.1"


def test_an_ipv6_listening_address_gets_an_ipv6_server(monkeypatch):
    import socket
    import web_door
    monkeypatch.setenv("WORKER_HOST", "::1")
    server = web_door.make_server(0, "secret")
    try:
        assert server.address_family == socket.AF_INET6
    finally:
        server.server_close()
