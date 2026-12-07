"""Buddy's half of a family backup: every data file, packed into one .tar.gz, and back again.

The family server asks for this when the admin taps "Download everything" (see
server/src/backup.ts) and puts it inside the family's backup file. "Erase everything" deletes
Buddy's files, and "Import from a backup" (only on an empty Family Buddy) puts a backup's in.

Only Buddy's own data files are packed (the list below), never its code or settings, so this
works the same on a server (BUDDY_DATA_DIR) and on a laptop (files next to the code).

Every file in a backup is checked before anything is touched (names, sizes, readable JSON, a
real chat database), so a bad or tampered file changes nothing.
"""

import io
import json
import os
import shutil
import sqlite3
import tarfile
import tempfile
from datetime import datetime

import paths

# Every file and folder Buddy keeps the family's things in. A check makes sure each data file
# named in the code is on this list, so a new one can't be left out of backups by mistake.
KEPT = [
    "accounts.json", "always_allowed.json", "approvals.json", "calendar.json", "chats.db", "chats.json",
    "class_alerts.json", "clock.json", "event_alerts.json", "food.json", "groceries.json", "list_alerts.json",
    "list_sharing.json", "lists.json", "lists_meta.json", "meals.json", "memory.json", "memory.md",
    "outbox_files", "people.json", "reminders.json", "routines.json", "state.json", "timetables.json",
]
FOLDERS = {"outbox_files"}
CHATS = "chats.db"
# The chat database's own side files, which go with it.
SIDE_FILES = [CHATS + "-wal", CHATS + "-shm", CHATS + "-journal"]
# Far more than a family's lists and chats ever need; stops a strange file from filling the disk.
MOST_BYTES = 2_000_000_000


class BadBackup(ValueError):
    """The backup can't be used. Nothing was changed."""


def folder():
    """Where Buddy's data files are: the data disk on a server, or next to the code."""
    return paths.DATA_DIR or "."


def make(where=None):
    """Every data file, as the bytes of one .tar.gz. Hold gateway.TURN_LOCK while calling."""
    where = where or folder()
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:gz") as tar:
        for name in KEPT:
            path = os.path.join(where, name)
            if name == CHATS:
                if os.path.isfile(path):
                    add_bytes(tar, name, copy_of_chats(path))
            elif name in FOLDERS:
                if os.path.isdir(path):
                    for inside in sorted(os.listdir(path)):
                        if os.path.isfile(os.path.join(path, inside)):
                            tar.add(os.path.join(path, inside), arcname=name + "/" + inside, recursive=False)
            elif os.path.isfile(path):
                tar.add(path, arcname=name, recursive=False)
    return out.getvalue()


def add_bytes(tar, name, data):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mtime = int(datetime.now().timestamp())
    tar.addfile(info, io.BytesIO(data))


def copy_of_chats(path):
    """The chat database as one complete copy, even if it is being written to right now."""
    with tempfile.TemporaryDirectory() as scratch:
        copy = os.path.join(scratch, CHATS)
        source, target = sqlite3.connect(path), sqlite3.connect(copy)
        try:
            source.backup(target)
        finally:
            source.close()
            target.close()
        with open(copy, "rb") as f:
            return f.read()


def read(data):
    """Check a backup and unpack it into memory: {name: bytes}. Raises BadBackup if anything is off."""
    try:
        tar = tarfile.open(fileobj=io.BytesIO(data), mode="r:gz")
        members = tar.getmembers()
    except (tarfile.TarError, OSError, EOFError):
        raise BadBackup("Buddy's part of the backup can't be opened.") from None
    files, total = {}, 0
    for member in members:
        name = member.name
        if member.isdir() and name in FOLDERS:
            continue
        if not member.isfile() or not allowed_name(name):
            raise BadBackup("Buddy's part of the backup has something unexpected in it: " + name[:80])
        total += member.size
        if total > MOST_BYTES:
            raise BadBackup("Buddy's part of the backup is too big.")
        files[name] = tar.extractfile(member).read()
    for name, content in files.items():
        if name.endswith(".json"):
            try:
                json.loads(content.decode("utf-8"))
            except (UnicodeDecodeError, ValueError):
                raise BadBackup("Buddy's " + name + " in the backup is damaged.") from None
        elif name == CHATS and not is_database(content):
            raise BadBackup("Buddy's chat history in the backup is damaged.")
    return files


def allowed_name(name):
    """Only the data files Buddy knows, and plain files inside its folders: no paths elsewhere."""
    if name in KEPT and name not in FOLDERS:
        return True
    top, _, rest = name.partition("/")
    return (top in FOLDERS and bool(rest) and "/" not in rest and "\\" not in rest
            and rest not in (".", "..") and not rest.startswith("."))


def is_database(content):
    with tempfile.TemporaryDirectory() as scratch:
        path = os.path.join(scratch, CHATS)
        with open(path, "wb") as f:
            f.write(content)
        try:
            db = sqlite3.connect(path)
            try:
                return db.execute("PRAGMA quick_check").fetchone()[0] == "ok"
            finally:
                db.close()
        except sqlite3.DatabaseError:
            return False


def erase(where=None):
    """Delete every one of Buddy's data files. Hold gateway.TURN_LOCK while calling."""
    where = where or folder()
    for name in KEPT + SIDE_FILES:
        path = os.path.join(where, name)
        if os.path.isdir(path) and not os.path.islink(path):
            shutil.rmtree(path)
        elif os.path.lexists(path):
            os.remove(path)


def bring_in(data, where=None):
    """Put the files from a backup in place of Buddy's own. Hold gateway.TURN_LOCK while calling.

    Only used on an empty Family Buddy (the server checks), so nothing of value is replaced.
    Every file is checked first: a bad backup raises BadBackup and changes nothing. Returns how
    many files came in.
    """
    where = where or folder()
    files = read(data)
    erase(where)
    for name, content in files.items():
        target = os.path.join(where, *name.split("/"))
        os.makedirs(os.path.dirname(target) or ".", exist_ok=True)
        # Written beside the real name, then swapped in, so a file is never half-written.
        with open(target + ".part", "wb") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        os.replace(target + ".part", target)
    return len(files)


# What the family keeps in Buddy. Housekeeping files (the clock, who has an account, what was
# already sent) don't count: Buddy writes those by itself on an empty Family Buddy too.
FAMILY_FILES = ["lists.json", "memory.json", "calendar.json", "people.json", "reminders.json", "routines.json",
                "timetables.json", "meals.json", "food.json"]


def has_family_data(where=None):
    """Does Buddy hold anything of the family's: a list, a note, an event, a reminder…?"""
    where = where or folder()
    for name in FAMILY_FILES:
        try:
            with open(os.path.join(where, name), encoding="utf-8") as f:
                saved = json.load(f)
        except FileNotFoundError:
            continue
        except (OSError, ValueError):
            return True  # can't tell, so it isn't treated as empty
        if has_anything(saved):
            return True
    return False


def has_anything(saved):
    if isinstance(saved, dict):
        return any(has_anything(v) for v in saved.values())
    if isinstance(saved, list):
        return len(saved) > 0
    return saved not in (None, "", 0, False)
