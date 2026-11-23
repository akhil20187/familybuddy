"""Where the bot's own messages go: Telegram, or the outbox for the family app.

A chat from the app has an id starting 'app:'. The bot cannot reach the app by
itself, so a reminder or routine for such a chat waits in an outbox, a table in
the chat database. The app's server collects it from there every few seconds.
"""

from datetime import datetime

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
    return db


def send_message(chat_id, text, ask=None, choices=None):
    """Send the bot's own message: into the outbox for an app chat, otherwise by Telegram.

    `ask` and `choices` make it a question with buttons in the app (see approvals.py).
    Returns the outbox number for an app chat, and None for Telegram.
    """
    if not is_app_chat(chat_id):
        telegram.send_message(chat_id, text)
        return None
    db = open_outbox()
    with db:
        number = db.execute("INSERT INTO outbox (chat, text, at, ask, choices) VALUES (?, ?, ?, ?, ?)",
                            (str(chat_id), text, datetime.now().isoformat(timespec="seconds"),
                             ask, ",".join(choices) if choices else None)).lastrowid
    db.close()
    return number


def outbox_since(after_id):
    """Every outbox message with a number above after_id, oldest first."""
    db = open_outbox()
    rows = db.execute("SELECT id, chat, text, at, ask, choices FROM outbox WHERE id > ? ORDER BY id",
                      (int(after_id),)).fetchall()
    db.close()
    return [{"id": row[0], "chat_id": row[1], "text": row[2], "at": row[3],
             **({"ask": row[4], "choices": (row[5] or "yes,no").split(",")} if row[4] else {})} for row in rows]
