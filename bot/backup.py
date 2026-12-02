"""Buddy's half of a family backup: every data file, packed into one .tar.gz, and back again.

The family server asks for this when the admin taps "Download everything" (see
server/src/backup.ts) and puts it inside the family's backup file. When the admin restores
a backup, the server hands this part back and Buddy swaps it in for its current files.

Only Buddy's own data files are packed (the list below), never its code or settings, so this
works the same on a server (BUDDY_DATA_DIR) and on a laptop (files next to the code).

A restore is careful:
  - every file is checked before anything is touched (names, sizes, readable JSON, a real
    chat database), so a bad or tampered file changes nothing;
  - the files Buddy had just before are moved into a folder "before-restore-<date>" beside
    them, so a mistaken restore can be undone by hand. Only the newest such folder is kept.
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
BEFORE = "before-restore-"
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


def restore(data, where=None):
    """Swap Buddy's current data files for the ones in a backup. Hold gateway.TURN_LOCK while calling.

    Returns how many files were restored. Raises BadBackup (and changes nothing) if the backup
    can't be used.
    """
    where = where or folder()
    files = read(data)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    staging = os.path.join(where, ".restoring-" + stamp)
    kept = os.path.join(where, BEFORE + stamp)
    # Unpack beside the real files first, so swapping them in is quick and can't run out of room half-way.
    os.makedirs(staging)
    try:
        for name, content in files.items():
            target = os.path.join(staging, *name.split("/"))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "wb") as f:
                f.write(content)
                f.flush()
                os.fsync(f.fileno())
        os.makedirs(kept)
        # What Buddy had until now goes aside (with the chat database's side files)...
        for name in KEPT + [CHATS + "-wal", CHATS + "-shm", CHATS + "-journal"]:
            if os.path.lexists(os.path.join(where, name)):
                os.replace(os.path.join(where, name), os.path.join(kept, name))
        # ...and the backup's files take their place.
        for name in os.listdir(staging):
            os.replace(os.path.join(staging, name), os.path.join(where, name))
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    tidy_old_copies(where, keep=os.path.basename(kept))
    return sum(1 for name in files)


def tidy_old_copies(where, keep):
    """Only the newest "before-restore" folder is kept, so restores don't slowly fill the disk."""
    for name in os.listdir(where):
        if name.startswith(BEFORE) and name != keep and os.path.isdir(os.path.join(where, name)):
            shutil.rmtree(os.path.join(where, name), ignore_errors=True)
