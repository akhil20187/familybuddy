"""Ask me first: a Yes/No question before the bot takes a step that matters.

Some tools do things that cost money or cannot be taken back, such as placing an order.
For those, the model asking is not enough. The step is set aside here, the family is
shown exactly what it is, and it runs only when the person who asked presses Yes.

The step is kept in a small file, so the bot is free to carry on with other things while
it waits, and a restart does not lose the question. Each chat has one question at a time.

What makes this safe:

- Which tools need a Yes is a list in tools.py (ASK_FIRST). The model cannot change it.
- The question is put together here from the step itself, never from the model's words.
- Only a button press counts. A typed "yes" could have come from a web page or an email.
- The step that runs is the saved one, with exactly what it was given when shown.
"""

import json
import os
import re
import time
import unicodedata
import uuid

import mcp_tools
import deliver
import telegram

FILE = "approvals.json"
# How long a question stays open. A press after this counts as No.
MINUTES = 10
# The longest a question may be. A step too long to show in full is refused, never cut:
# the family must see everything they are saying Yes to.
MAX_QUESTION = 1500

NOT_DONE = ("Not done yet. This step needs the family's Yes, so they have been sent a question with "
            "Yes and No buttons. Tell them you are waiting for their answer. Do not say it was done.")


def load():
    """Every waiting question, by chat. A file that cannot be read counts as no questions."""
    try:
        with open(FILE) as file:
            waiting = json.load(file)
    except (OSError, ValueError):
        return {}
    return waiting if isinstance(waiting, dict) else {}


def save(waiting):
    with open(FILE + ".part", "w") as file:
        json.dump(waiting, file, indent=2)
    os.replace(FILE + ".part", FILE)


# The name of a detail is shown as it is, so it may hold only letters, digits and underscores.
PLAIN_NAME = re.compile(r"[A-Za-z0-9_]+")
# Kinds of character that draw nothing, change the order letters are shown in, or break
# the line: controls, format marks, line and paragraph separators, and unassigned ones.
HIDDEN_KINDS = {"Cc", "Cf", "Zl", "Zp", "Co", "Cn"}


def in_plain_sight(words):
    """The same words, with every hidden character written out as its code, such as \\u202e."""
    return "".join("\\u" + format(ord(letter), "04x") if unicodedata.category(letter) in HIDDEN_KINDS
                   else letter for letter in words)


def describe(asker, name, tool_input):
    """The question shown to the family: who asked, which tool, and everything it is given.

    Each detail is written the way a program would write it, on one line, so a detail with
    a line break tucked inside cannot pass itself off as a second detail.
    """
    lines = [asker + ", shall I do this?", "", name.replace(mcp_tools.JOIN, ": ", 1)]
    for key, value in (tool_input or {}).items():
        if not isinstance(key, str) or not PLAIN_NAME.fullmatch(key):
            raise ValueError("one of this step's details has a name that is not a plain word, "
                             "so it was not asked.")
        lines.append("  " + key + ": " + in_plain_sight(json.dumps(value, ensure_ascii=False)))
    words = "\n".join(lines)
    if len(words) > MAX_QUESTION:
        raise ValueError("this step is too long to show the family in full, so it was not asked. "
                         "Make it smaller, for example fewer items at a time.")
    return words


def ask(context, name, tool_input):
    """Set a step aside and send the family the question. Returns what to tell the model."""
    context = context or {}
    chat_id, asker_id = context.get("chat_id"), context.get("sender_id")
    if chat_id is None or asker_id is None:
        # The terminal chat and routines have nobody to press a button.
        raise ValueError("this step needs a Yes from a family member, and it can only be asked for in a Telegram chat.")
    if deliver.is_app_chat(chat_id):
        raise ValueError(deliver.NO_BUTTONS_IN_APP)
    words = describe(context.get("sender", "Someone"), name, tool_input)
    number = uuid.uuid4().hex[:12]
    # Send the new question first. If that fails, the old one is left exactly as it was.
    message_id = telegram.send_buttons(chat_id, words, [("Yes", "yes:" + number), ("No", "no:" + number)])
    waiting = load()
    old = waiting.pop(str(chat_id), None)
    if old:
        retire(old, "Replaced by a newer question. Nothing was done.")
    waiting[str(chat_id)] = {
        "id": number, "chat_id": chat_id, "asker_id": asker_id, "asker": context.get("sender", "Someone"),
        "tool": name, "input": tool_input or {}, "words": words, "message_id": message_id, "at": time.time(),
    }
    save(waiting)
    return NOT_DONE


def retire(question, outcome):
    """Rewrite a question's message so its buttons go away and it says how it ended."""
    try:
        telegram.edit_message(question["chat_id"], question["message_id"], question["words"] + "\n\n" + outcome)
    except Exception:
        pass  # the question is closed in our file either way, which is what counts


def answer(data, presser_id):
    """Work out what a button press means. Returns the outcome and the question it was for.

    The outcome is one of: 'yes', 'no', 'late', 'not yours' or 'gone'. On 'yes', 'no' and
    'late' the question is closed for good, so it can never be answered twice, and
    question['pressed'] says which button it was.
    """
    choice, _, number = str(data).partition(":")
    waiting = load()
    question = next((one for one in waiting.values() if one["id"] == number), None)
    if question is None or choice not in ("yes", "no"):
        return "gone", None
    if str(presser_id) != str(question["asker_id"]):
        return "not yours", question
    del waiting[str(question["chat_id"])]
    save(waiting)
    question["pressed"] = choice
    if time.time() - question["at"] > MINUTES * 60:
        return "late", question
    return choice, question
