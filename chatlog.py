"""The chat log: a plain record of what was said, so a chat survives a restart.

While the program runs, each chat is kept in memory with everything in it:
tool calls, tool results and the model's working-out. None of that is saved.
Only the words are: what the person said and what the bot replied. The lists,
reminders and notes live in their own files, so nothing important is lost.

The file keeps every line, like a diary. After a restart the bot is handed
only the most recent part.

This file knows nothing about AI or Telegram.
"""

import json
from datetime import datetime

# Where the log is saved.
CHATS_FILE = "chats.json"
# How many recent lines a chat gets back after a restart.
KEEP_ON_RESTART = 40


def read_all():
    """Every chat's log: {"chat id": [{"who": ..., "text": ..., "at": ...}]}. Empty if none or damaged."""
    try:
        with open(CHATS_FILE) as f:
            saved = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {}
    return saved if isinstance(saved, dict) else {}


def record(chat_id, said, answer):
    """Write down one exchange: what the person said, and what the bot replied.

    Both lines are saved together, after the reply exists, so the log never
    holds a question with no answer.
    """
    chats = read_all()
    lines = chats.setdefault(str(chat_id), [])
    now = datetime.now().isoformat(timespec="seconds")
    lines.append({"who": "user", "text": said, "at": now})
    lines.append({"who": "bot", "text": answer, "at": now})
    with open(CHATS_FILE, "w") as f:
        json.dump(chats, f, indent=2, ensure_ascii=False)


def history(chat_id, last=KEEP_ON_RESTART):
    """The recent part of one chat, in the shape the model expects."""
    lines = read_all().get(str(chat_id), [])[-last:]
    # A conversation must open with the person, not the bot.
    while lines and lines[0].get("who") != "user":
        lines = lines[1:]
    return [
        {"role": "user" if line["who"] == "user" else "assistant", "content": line["text"]}
        for line in lines
    ]
