"""Saving and reading Buddy's data files safely.

A save writes the new contents to a temporary file beside the real one, makes sure it is on
the disk, then swaps it in with one step. If Buddy is stopped half-way (a restart, a deploy,
a crash), the real file is still the old version, never half of each.

A file that can't be read (damaged, cut off, empty) is never treated as "nothing saved yet",
because the next save would then write that emptiness over the family's data. Instead a copy
of it is kept beside it, it is left exactly as it is, and DamagedFile is raised so the problem
is noticed.
"""

import json
import os
import shutil
import tempfile
from datetime import datetime


class DamagedFile(Exception):
    """A data file that can't be read. Nothing was changed."""


def read_json(path, default):
    """The file's contents. A missing file gives `default` (call it if it's a function, e.g. list)."""
    try:
        with open(path) as f:
            return json.load(f)
    except FileNotFoundError:
        return default() if callable(default) else default
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise damaged(path) from None


def read_text(path):
    """A text file's contents, or None if it doesn't exist yet."""
    try:
        with open(path) as f:
            return f.read()
    except FileNotFoundError:
        return None
    except UnicodeDecodeError:
        raise damaged(path) from None


def damaged(path):
    """Keep a copy of a damaged file and say so. The file itself is left as it is."""
    kept = path + ".damaged-" + datetime.now().strftime("%Y%m%d-%H%M%S")
    try:
        shutil.copy2(path, kept)
        where = " A copy was kept as " + os.path.basename(kept) + "."
    except OSError:
        where = ""
    name = os.path.basename(path)
    print("Buddy can't read " + name + "; nothing was changed." + where)
    return DamagedFile(
        "Buddy's " + name + " file can't be read, so nothing was changed." + where
        + " Whoever looks after Buddy can restore it from a backup."
    )


def write_text(path, text):
    """Replace the file's contents in one step (see the top of this file)."""
    folder = os.path.dirname(os.path.abspath(path))
    handle, part = tempfile.mkstemp(dir=folder, prefix="." + os.path.basename(path) + ".", suffix=".part")
    try:
        with os.fdopen(handle, "w") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(part, path)
    except BaseException:
        try:
            os.remove(part)
        except OSError:
            pass
        raise


def write_json(path, data, indent=2):
    write_text(path, json.dumps(data, indent=indent))
