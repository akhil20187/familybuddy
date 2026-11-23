"""Files Buddy sends into app chats: which kinds are allowed, how big, and where they wait.

A file waits in FOLDER, named only by its outbox number, until the app's server has
collected it through the private door (see web_door.py); then Buddy deletes its copy.
The kind is read from the file's own first bytes, never from what the model says,
so a web page can't pass itself off as a PDF.
"""

import os
import zipfile

import paths

FOLDER = paths.data("outbox_files")
MAX_FILE_BYTES = 25_000_000
TOO_BIG = "That file is too big to send. The most is 25 MB."
NOT_ALLOWED = "Buddy can't send that kind of file."

# Kinds told apart by their first bytes.
STARTS = [
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"GIF87a", "image/gif"),
    (b"GIF89a", "image/gif"),
    (b"%PDF-", "application/pdf"),
    (b"\x1aE\xdf\xa3", "video/webm"),
]
# Office files are zips; the inside says which kind.
OFFICE = {
    ".xlsx": ("xl/", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    ".docx": ("word/", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ".pptx": ("ppt/", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
}
# Older Office files share one "compound file" start; the name says which.
OLD_OFFICE = {".xls": "application/vnd.ms-excel", ".doc": "application/msword", ".ppt": "application/vnd.ms-powerpoint"}
TEXT = {".csv": "text/csv", ".txt": "text/plain"}


def kind_of(path, filename):
    """The file's type, read from its bytes. Raises ValueError for anything not allowed."""
    with open(path, "rb") as f:
        head = f.read(16)
    extension = os.path.splitext(str(filename or ""))[1].lower()
    for start, mime in STARTS:
        if head.startswith(start):
            return mime
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head[4:8] == b"ftyp":
        return "video/quicktime" if head[8:10] == b"qt" else "video/mp4"
    if head.startswith(b"PK\x03\x04") and extension in OFFICE:
        inside, mime = OFFICE[extension]
        try:
            with zipfile.ZipFile(path) as z:
                names = z.namelist()
        except zipfile.BadZipFile:
            raise ValueError(NOT_ALLOWED)
        if "[Content_Types].xml" in names and any(n.startswith(inside) for n in names):
            return mime
        raise ValueError(NOT_ALLOWED)
    if head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1") and extension in OLD_OFFICE:
        return OLD_OFFICE[extension]
    if extension in TEXT:
        with open(path, "rb") as f:
            sample = f.read(4096)
        if b"\0" not in sample:
            try:
                sample.decode("utf-8")
            except UnicodeDecodeError as problem:
                if problem.start < len(sample) - 4:  # a letter cut in half at the end is fine
                    raise ValueError(NOT_ALLOWED)
            return TEXT[extension]
    raise ValueError(NOT_ALLOWED)


def check(path, filename):
    """Size and kind, before anything goes in the outbox. Returns (mime, size)."""
    size = os.path.getsize(path)
    if size > MAX_FILE_BYTES:
        raise ValueError(TOO_BIG)
    if size == 0:
        raise ValueError("That file is empty, so there's nothing to send.")
    return kind_of(path, filename), size


def where(number):
    return os.path.join(FOLDER, str(int(number)))


def forget(number):
    """Delete Buddy's copy once the server has it. Fine if it is already gone."""
    try:
        os.remove(where(number))
    except FileNotFoundError:
        pass


def tidy_name(filename):
    """A file name safe to show: no folders, no odd characters, not too long."""
    name = os.path.basename(str(filename or "").replace("\\", "/")).strip()
    name = "".join(c for c in name if c.isalnum() or c in " ._-()") or "file"
    if len(name) > 60:  # long enough for a real name; too short for a hidden sentence
        stem, ending = os.path.splitext(name)
        name = stem[:60 - len(ending)] + ending
    return name
