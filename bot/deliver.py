"""Where the bot's own messages go: Telegram, or the outbox for the family app.

A chat from the app has an id starting 'app:'. The bot cannot reach the app by
itself, so a reminder or routine for such a chat waits in an outbox, a table in
the chat database. The app's server collects it from there every few seconds.
"""

import os
import shutil
from datetime import datetime

import chat_files
import chatlog
import telegram

OUTBOX = """
CREATE TABLE IF NOT EXISTS outbox (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    chat TEXT NOT NULL,
    text TEXT NOT NULL,
    at   TEXT NOT NULL
)
"""

# Every grown-up in the family app at once: the server gives each their own copy.
FAMILY = "app:*family"


def to_people(user_ids):
    """The address for just these people in the app (say, the ones a list is shared with)."""
    return "app:*to:" + ",".join(str(u) for u in user_ids)


def to_names(names):
    """The address for family members by first name. The server sends it to the grown-ups with
    those names, or to everyone if any of them is a kid (or isn't in the app)."""
    return "app:*names:" + ",".join(" ".join(str(n).split()).replace(",", " ") for n in names)


# What the model is told when it tries something only Telegram can show.
NO_PICTURES_IN_APP = "Pictures can't be sent to the app yet."


def is_app_chat(chat_id):
    """Is this a chat in the family app, rather than Telegram?"""
    return str(chat_id).startswith("app:")


def open_outbox():
    db = chatlog.connect()
    db.execute(OUTBOX)
    # A question with buttons: its number, and which buttons ("yes,no" or "yes,always,no").
    columns = {row[1] for row in db.execute("PRAGMA table_info(outbox)")}
    if "ask" not in columns:
        db.execute("ALTER TABLE outbox ADD COLUMN ask TEXT")
    if "choices" not in columns:
        db.execute("ALTER TABLE outbox ADD COLUMN choices TEXT")
    # What the message is (reply, reminder, birthday…), so the server notifies the right way.
    if "kind" not in columns:
        db.execute("ALTER TABLE outbox ADD COLUMN kind TEXT")
    # The app screen a notification opens, like "/lists/groceries" (otherwise the chat).
    if "screen" not in columns:
        db.execute("ALTER TABLE outbox ADD COLUMN screen TEXT")
    # A file waiting in chat_files.FOLDER, or a Family paper's number (see chat_files.py).
    for column, kind in (("file_name", "TEXT"), ("file_mime", "TEXT"), ("file_size", "INTEGER"), ("paper_id", "INTEGER")):
        if column not in columns:
            db.execute(f"ALTER TABLE outbox ADD COLUMN {column} {kind}")
    return db


def send_message(chat_id, text, ask=None, choices=None, kind=None, screen=None):
    """Send the bot's own message: into the outbox for an app chat, otherwise by Telegram.

    `ask` and `choices` make it a question with buttons in the app (see approvals.py).
    `kind` says what it is, for notifications: reply, reminder, routine, summary, event,
    birthday, paper or list.
    Returns the outbox number for an app chat, and None for Telegram.
    """
    if not is_app_chat(chat_id):
        telegram.send_message(chat_id, text)
        return None
    db = open_outbox()
    with db:
        number = db.execute("INSERT INTO outbox (chat, text, at, ask, choices, kind, screen) VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (str(chat_id), text, datetime.now().isoformat(timespec="seconds"),
                             ask, ",".join(choices) if choices else None, kind, screen)).lastrowid
    db.close()
    return number


def sender(kind):
    """send_message, labelled with a kind: for jobs that take a `send(chat_id, text)`."""
    return lambda chat_id, text: send_message(chat_id, text, kind=kind)


def send_file(chat_id, caption, path, filename):
    """Put a file in the outbox for an app chat, with a short caption. Returns its outbox number.

    The file is moved into chat_files.FOLDER and named by that number; the server collects it.
    Only for app chats: Telegram keeps its own way of sending a screenshot.
    """
    if not is_app_chat(chat_id):
        raise ValueError("files can only be sent into a chat in the family app.")
    name = chat_files.tidy_name(filename)
    mime, size = chat_files.check(path, name)
    os.makedirs(chat_files.FOLDER, exist_ok=True)
    db = open_outbox()
    try:
        with db:
            number = db.execute(
                "INSERT INTO outbox (chat, text, at, file_name, file_mime, file_size) VALUES (?, ?, ?, ?, ?, ?)",
                (str(chat_id), str(caption or ""), datetime.now().isoformat(timespec="seconds"), name, mime, size),
            ).lastrowid
            # Inside the same step: if the move fails, the outbox row is taken back too.
            shutil.move(path, chat_files.where(number))
    finally:
        db.close()
    return number


def send_paper(chat_id, caption, paper_id):
    """Send a Family paper by its number. The server attaches the paper itself (never Buddy)."""
    if not is_app_chat(chat_id):
        raise ValueError("papers can only be sent into a chat in the family app.")
    db = open_outbox()
    with db:
        number = db.execute("INSERT INTO outbox (chat, text, at, paper_id) VALUES (?, ?, ?, ?)",
                            (str(chat_id), str(caption or ""), datetime.now().isoformat(timespec="seconds"),
                             int(paper_id))).lastrowid
    db.close()
    return number


def outbox_since(after_id):
    """Every outbox message with a number above after_id, oldest first."""
    db = open_outbox()
    rows = db.execute("SELECT id, chat, text, at, ask, choices, file_name, file_mime, file_size, paper_id, kind, screen "
                      "FROM outbox WHERE id > ? ORDER BY id", (int(after_id),)).fetchall()
    db.close()
    return [{"id": row[0], "chat_id": row[1], "text": row[2], "at": row[3],
             **({"ask": row[4], "choices": (row[5] or "yes,no").split(",")} if row[4] else {}),
             **({"file": {"name": row[6], "mime": row[7], "size": row[8]}} if row[6] else {}),
             **({"paper": row[9]} if row[9] is not None else {}),
             **({"kind": row[10]} if row[10] else {}),
             **({"screen": row[11]} if row[11] else {})} for row in rows]
