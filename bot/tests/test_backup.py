"""Buddy's half of a family backup: everything goes in, comes back the same, and a bad file changes nothing."""

import glob
import io
import json
import os
import re
import tarfile
import urllib.request

import pytest

import backup
import chatlog
import deliver
import family_clock
import lists
from tests.test_web_door import SECRET, door  # noqa: F401  (door is a fixture)


@pytest.fixture
def here(tmp_list, tmp_path, monkeypatch):
    """Buddy's data folder for the check: the same throwaway folder the other files point at."""
    monkeypatch.setattr(backup, "folder", lambda: str(tmp_path))
    return tmp_path


def names_in(data):
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        return sorted(tar.getnames())


def packed(files):
    """A .tar.gz made by hand: {name: bytes}."""
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:gz") as tar:
        for name, content in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(content)
            tar.addfile(info, io.BytesIO(content))
    return out.getvalue()


def test_every_data_file_in_the_code_is_in_backups():
    named = set()
    for path in glob.glob(os.path.join(os.path.dirname(backup.__file__), "*.py")):
        named |= set(re.findall(r'paths\.data\("([^"]+)"\)', open(path, encoding="utf-8").read()))
    assert named, "found no data files at all"
    missing = named - set(backup.KEPT)
    assert not missing, "add these to backup.KEPT so they are in backups: " + ", ".join(sorted(missing))


def test_a_backup_holds_the_lists_chats_and_waiting_files_and_restores_them(here):
    lists.add_items("groceries", ["milk", "eggs"], by="Asha")
    db = chatlog.connect()
    with db:
        chatlog.add_line(db, "app:u1", "Asha", "hello Buddy", "2026-12-01T10:00")
    db.close()
    number = deliver.send_message("app:u1", "Don't forget the milk", kind="reminder")
    os.makedirs(here / "outbox_files")
    (here / "outbox_files" / "7").write_bytes(b"%PDF-1.4 a waiting file")
    (here / "unrelated.txt").write_text("not Buddy's")

    data = backup.make()
    names = names_in(data)
    assert {"lists.json", "chats.db", "outbox_files/7"} <= set(names)
    assert "unrelated.txt" not in names

    # Things change after the backup...
    lists.add_items("groceries", ["bread"], by="Asha")
    (here / "outbox_files" / "7").unlink()
    # ...and restoring puts them back exactly as they were.
    assert backup.restore(data) == len(names)
    assert [i["name"] for i in lists.load_all()["groceries"]] == ["milk", "eggs"]
    assert "hello Buddy" in str(chatlog.lines_of("app:u1"))
    assert [i["id"] for i in deliver.outbox_since(0)] == [number]
    assert (here / "outbox_files" / "7").read_bytes() == b"%PDF-1.4 a waiting file"
    # What Buddy had just before is kept aside, in case the restore was a mistake.
    kept = glob.glob(str(here / "before-restore-*"))
    assert len(kept) == 1 and "bread" in open(os.path.join(kept[0], "lists.json")).read()
    assert (here / "unrelated.txt").exists()


def test_files_not_in_the_backup_are_gone_after_restoring(here):
    data = backup.make()  # nothing saved yet
    lists.add_items("groceries", ["milk"], by="Asha")
    backup.restore(data)
    assert lists.load_all() == {}


@pytest.mark.parametrize("files", [
    {"../evil.json": b"{}"},
    {"/etc/passwd": b"x"},
    {"outbox_files/../lists.json": b"{}"},
    {"outbox_files/a/b": b"x"},
    {"skills/new.md": b"x"},
    {"lists.json": b"{not json"},
    {"chats.db": b"not a database"},
])
def test_a_bad_or_strange_backup_changes_nothing(here, files):
    lists.add_items("groceries", ["milk"], by="Asha")
    before = sorted(os.listdir(here))
    with pytest.raises(backup.BadBackup):
        backup.restore(packed(files))
    assert sorted(os.listdir(here)) == before
    assert [i["name"] for i in lists.load_all()["groceries"]] == ["milk"]


def test_a_link_in_the_backup_is_refused(here):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:gz") as tar:
        info = tarfile.TarInfo("lists.json")
        info.type = tarfile.SYMTYPE
        info.linkname = "/etc/passwd"
        tar.addfile(info)
    with pytest.raises(backup.BadBackup):
        backup.restore(out.getvalue())


def test_not_a_backup_at_all_is_refused(here):
    with pytest.raises(backup.BadBackup):
        backup.restore(b"hello")


def test_only_the_newest_before_restore_folder_is_kept(here):
    data = backup.make()
    for _ in range(3):
        backup.restore(data)
    assert len(glob.glob(str(here / "before-restore-*"))) == 1


def test_the_door_hands_over_a_backup_and_takes_one_back(here, door):  # noqa: F811
    lists.add_items("groceries", ["milk"], by="Asha")
    family_clock.apply("Asia/Kolkata")

    def raw(method, path, data=None, secret=SECRET):
        request = urllib.request.Request(door.base + path, data=data, method=method)
        request.add_header("X-Worker-Secret", secret)
        try:
            with urllib.request.urlopen(request, timeout=10) as answer:
                return answer.status, answer.read()
        except urllib.error.HTTPError as problem:
            return problem.code, problem.read()

    assert raw("GET", "/backup", secret="wrong")[0] == 401
    status, data = raw("GET", "/backup")
    assert status == 200 and "lists.json" in names_in(data)

    lists.add_items("groceries", ["bread"], by="Asha")
    status, body = raw("POST", "/restore", data)
    assert status == 200 and json.loads(body)["restored"] >= 1
    assert [i["name"] for i in lists.load_all()["groceries"]] == ["milk"]

    status, body = raw("POST", "/restore", b"not a backup")
    assert status == 400 and "can't be opened" in json.loads(body)["error"]
    assert raw("POST", "/restore", data, secret="wrong")[0] == 401
