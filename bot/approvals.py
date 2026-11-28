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

import paths
import json
import os
import re
import time
import unicodedata
import uuid

import chatlog
import mcp_tools
import deliver
import store
import telegram

FILE = paths.data("approvals.json")
# Steps someone said "Always allow" to, by person: {"<person id>": ["<step key>", ...]}.
ALWAYS_FILE = paths.data("always_allowed.json")
# How long a question stays open. A press after this counts as No.
MINUTES = 10
# The longest a question may be. A step too long to show in full is refused, never cut:
# the family must see everything they are saying Yes to.
MAX_QUESTION = 1500

CODE_WAITING = ("Not done yet. The person has been sent a box in the app to type the code into. Tell them to "
                "type the code they were sent into the box under your message, and that you'll carry on once "
                "they send it. Don't talk about buttons. Do not say it was done.")
NOT_DONE = ("Not done yet. This step needs the family's Yes, so they have been sent a question with "
            "Yes and No buttons. Stop here and tell them, in one short sentence, that you'll carry on "
            "with the rest by yourself as soon as they tap Yes (they don't need to ask again). Do not "
            "list the steps still to do. Do not say it was done.")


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


def describe(asker, name, tool_input, host=None):
    """The question shown to the family: who asked, which tool, and everything it is given.

    Each detail is written the way a program would write it, on one line, so a detail with
    a line break tucked inside cannot pass itself off as a second detail.
    """
    if name == "browser" and (tool_input or {}).get("action") == "ask_code":
        why = " ".join(str((tool_input or {}).get("why") or "This site sent you a code").split())[:140]
        return (asker + ": " + why.rstrip(".") + ".\n\nType the code here. It goes straight into the page on "
                + str(host) + ", and Buddy never sees it.")
    if name == "browser" and (tool_input or {}).get("action") == "sign_in":
        import vault
        from urllib.parse import urlsplit
        login = vault.find(tool_input.get("login"))
        if not login:
            raise ValueError("there is no saved login called '" + str(tool_input.get("login")) + "'. The saved logins are: "
                             + (", ".join(vault.names()) or "none yet") + ".")
        return (asker + ", shall I sign in to " + login["name"] + "?\n\nWebsite: " + urlsplit(login["url"]).hostname
                + "\nAs: " + login["username"])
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
    is_code = is_code_question(name, tool_input)
    if is_code and not deliver.is_app_chat(chat_id):
        raise ValueError("a one-time code can only be asked for in the family app.")
    host = None
    if is_code:
        # Read once: the website shown in the question is the one the code may be typed on.
        import browser
        browser.ensure_public()
        host = browser.current_host()
        if not host:
            raise ValueError("couldn't tell which website is asking for the code, so no code was asked for.")
    words = describe(context.get("sender", "Someone"), name, tool_input, host)
    number = uuid.uuid4().hex[:12]
    if is_code:
        choices = ["code", "no"]  # a code box, or Cancel
    else:
        choices = ["yes", "always", "no"] if always_key(name, tool_input) else ["yes", "no"]
    # Send the new question first. If that fails, the old one is left exactly as it was.
    if deliver.is_app_chat(chat_id):
        # In the app the question waits in the outbox with its buttons, in the chat it was asked in.
        message_id = deliver.send_message(chatlog.log_name(chat_id, context.get("thread")), words,
                                          ask=number, choices=choices)
    else:
        buttons = [(LABELS[c], c + ":" + number) for c in choices]
        message_id = telegram.send_buttons(chat_id, words, buttons)
    waiting = load()
    old = waiting.pop(str(chat_id), None)
    if old:
        retire(old, "Replaced by a newer question. Nothing was done.")
    waiting[str(chat_id)] = {
        "id": number, "chat_id": chat_id, "thread": context.get("thread"),
        # For a code: which website it was asked for, so it's typed only there.
        **({"host": host} if is_code else {}),
        "asker_id": asker_id, "asker": context.get("sender", "Someone"),
        "tool": name, "input": tool_input or {}, "words": words, "message_id": message_id, "at": time.time(),
    }
    save(waiting)
    return CODE_WAITING if is_code else NOT_DONE


def retire(question, outcome):
    """Rewrite a question's message so its buttons go away and it says how it ended.
    (In the app, the server marks the question answered itself.)"""
    if deliver.is_app_chat(question["chat_id"]):
        return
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
    if question is None or choice not in ("yes", "no", "always", "code"):
        return "gone", None
    # A code question is answered with a code (or No); any other question never with a code.
    if (choice == "code") != is_code_question(question["tool"], question["input"]) and choice != "no":
        return "gone", None
    if choice == "always" and not always_key(question["tool"], question["input"]):
        return "gone", None  # "Always" was never offered for this step
    if str(presser_id) != str(question["asker_id"]):
        return "not yours", question
    del waiting[str(question["chat_id"])]
    save(waiting)
    question["pressed"] = choice
    if time.time() - question["at"] > MINUTES * 60:
        return "late", question
    if choice == "always":
        allow_always(question["asker_id"], always_key(question["tool"], question["input"]))
    return choice, question


# ---- "Always allow" ----
# Offered only for steps that can't spend money or be taken back: signing in to a saved
# login. Never for orders or payments, which always ask.
LABELS = {"yes": "Yes", "always": "Always allow", "no": "No"}


def is_code_question(name, tool_input):
    return name == "browser" and (tool_input or {}).get("action") == "ask_code"


def always_key(name, tool_input):
    """What "Always allow" would cover for this step, or None if it can't be offered."""
    tool_input = tool_input or {}
    if name == "browser" and tool_input.get("action") == "sign_in" and tool_input.get("login"):
        return "sign_in:" + str(tool_input["login"]).strip().lower()
    return None


def allow_always(person_id, key):
    everyone = store.read_json(ALWAYS_FILE, dict)
    keys = set(everyone.get(str(person_id), []))
    keys.add(key)
    everyone[str(person_id)] = sorted(keys)
    store.write_json(ALWAYS_FILE, everyone)


def stop_always(person_id, key):
    everyone = store.read_json(ALWAYS_FILE, dict)
    keys = set(everyone.get(str(person_id), [])) - {key}
    everyone[str(person_id)] = sorted(keys)
    store.write_json(ALWAYS_FILE, everyone)


def always_for(person_id):
    """Everything this person said "Always allow" to."""
    return store.read_json(ALWAYS_FILE, dict).get(str(person_id), [])


def always_allowed(context, name, tool_input):
    """Whether the person asking already said "Always allow" to this step."""
    key = always_key(name, tool_input)
    person = (context or {}).get("sender_id")
    if not key or person is None:
        return False
    return key in store.read_json(ALWAYS_FILE, dict).get(str(person), [])
