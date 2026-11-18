"""Routines: jobs the bot runs by itself, again and again, on a timer.

A reminder sends fixed words once. A routine is different in two ways: it repeats, and
when its time comes the model is woken up with the instruction the family saved, as if
they had just typed it. "Check my email every morning and tell me what is new" is one.

    someone says it in the chat   ->  the model saves it with the 'routine' tool
    the gateway looks every time round  ->  runs each routine whose time has come
    the model looks, then answers ->  sent to the chat, or nothing if there is no news

Nobody is watching when a routine runs. So during a run the model may only look at
things: the lists, the reminders and the email. It cannot change a list, set a reminder,
save a note, browse, search the web, or make another routine. That way a mistake, or an
email written to mislead it, cannot do damage.

Routines only run while the gateway is running on the laptop.
"""

import json
from datetime import datetime, timedelta

import reminders

ROUTINES_FILE = "routines.json"
SHORTEST_MINUTES = 5
MOST_ROUTINES = 5
# The only tools a run may use. All of them only look.
LOOKING_TOOLS = {"show_lists", "show_list", "show_reminders", "gmail__search_mail", "gmail__read_mail"}

TOOL = {
    "name": "routine",
    "description": (
        "A job you run by yourself, again and again, on a timer. Use it when someone asks for "
        "something to be done regularly, such as 'check my email every morning and tell me what is new'.\n"
        "- set: save a routine. Give 'instruction' (what to do each time, in the person's own words) "
        "and exactly one timing: 'every_minutes' (5 or more) or 'daily_at' (a time as HH:MM on the "
        "24-hour clock). Say in your reply what you set and when it runs.\n"
        "- show: list the routines, with their numbers.\n"
        "- stop: stop one. Give its 'number'. Use show first to find it.\n"
        "Each time a routine runs you may only look at things (lists, reminders, email), and you "
        "send a message only when there is something new to tell."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": ["set", "show", "stop"]},
            "instruction": {"type": "string", "description": "For set: what to do each time."},
            "every_minutes": {"type": "integer", "description": "For set: run every this many minutes. 5 or more."},
            "daily_at": {"type": "string", "description": "For set: run once a day at this time, HH:MM."},
            "number": {"type": "integer", "description": "For stop: the routine's number."},
        },
        "required": ["action"],
    },
}


def load_routines():
    try:
        with open(ROUTINES_FILE) as f:
            saved = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return []
    return saved if isinstance(saved, list) else []


def save_routines(all_routines):
    with open(ROUTINES_FILE, "w") as f:
        json.dump(all_routines, f, indent=2)


def timing(routine):
    """'every 30 minutes' or 'every day at 08:00'"""
    if routine.get("daily_at"):
        return "every day at " + routine["daily_at"]
    minutes = routine["every_minutes"]
    return "every " + str(minutes) + " minutes"


def set_routine(instruction, chat_id, by, every_minutes=None, daily_at=None, now=None):
    now = now or datetime.now()
    instruction = " ".join(str(instruction or "").split())
    if chat_id is None:
        return "Error: routines only work from the chat app, because they need a chat to send to."
    if not instruction:
        return "Error: give an 'instruction': what should be done each time?"
    if bool(every_minutes) == bool(daily_at):
        return "Error: give exactly one timing: 'every_minutes' or 'daily_at'."
    routine = {"instruction": instruction[:500], "chat_id": chat_id, "by": by}
    if daily_at:
        try:
            routine["daily_at"] = datetime.strptime(str(daily_at).strip(), "%H:%M").strftime("%H:%M")
        except ValueError:
            return "Error: could not read the time '" + str(daily_at) + "'. Write it as HH:MM, for example 08:00."
    else:
        if not isinstance(every_minutes, int) or every_minutes < SHORTEST_MINUTES:
            return "Error: the shortest gap is " + str(SHORTEST_MINUTES) + " minutes."
        routine["every_minutes"] = every_minutes

    all_routines = load_routines()
    if len(all_routines) >= MOST_ROUTINES:
        return "Error: there are already " + str(MOST_ROUTINES) + " routines, which is the most. Stop one first. " + show_routines()
    routine["id"] = max([r["id"] for r in all_routines], default=0) + 1
    # A new routine counts from now: its first run reports what is new since this moment.
    routine["last_run"] = now.isoformat(timespec="seconds")
    all_routines.append(routine)
    save_routines(all_routines)
    return "Routine " + str(routine["id"]) + " set, " + timing(routine) + ": " + routine["instruction"] + "."


def show_routines():
    all_routines = load_routines()
    if not all_routines:
        return "There are no routines set."
    return "Routines: " + "; ".join(
        str(r["id"]) + ". " + timing(r) + ", " + r["instruction"] + " (for " + str(r["by"]) + ")" for r in all_routines) + "."


def stop_routine(number):
    all_routines = load_routines()
    match = next((r for r in all_routines if str(r["id"]) == str(number)), None)
    if not match:
        return "Error: there is no routine " + str(number) + ". " + show_routines()
    all_routines.remove(match)
    save_routines(all_routines)
    return "Stopped routine " + str(match["id"]) + ": " + match["instruction"] + "."


def use(tool_input, context):
    """Carry out one request from the model's 'routine' tool."""
    action = tool_input.get("action")
    if action == "set":
        return set_routine(tool_input.get("instruction"), chat_id=context.get("chat_id"), by=context.get("sender", "you"),
                           every_minutes=tool_input.get("every_minutes"), daily_at=tool_input.get("daily_at"))
    if action == "show":
        return show_routines()
    if action == "stop":
        return stop_routine(tool_input.get("number"))
    return "Error: the action must be set, show or stop."


def is_due(routine, now):
    last = datetime.fromisoformat(routine["last_run"])
    if routine.get("daily_at"):
        hour, minute = (int(part) for part in routine["daily_at"].split(":"))
        todays = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
        return last < todays <= now
    return now - last >= timedelta(minutes=routine["every_minutes"])


def due(now=None):
    now = now or datetime.now()
    return [routine for routine in load_routines() if is_due(routine, now)]


def briefing(routine, now):
    """What the model is told at the start of one run."""
    last = datetime.fromisoformat(routine["last_run"])
    return (
        "This is a routine that " + str(routine["by"]) + " set up for you to run " + timing(routine)
        + ". Nobody has sent a message just now: a timer woke you.\n\n"
        "Their instruction: " + routine["instruction"] + "\n\n"
        "It is now " + reminders.friendly(now) + ". You last ran this at " + reminders.friendly(last)
        + ". Tell them only what is new since then. To find email that arrived since then, put these "
        "exact words in your email search: after:" + str(int(last.timestamp())) + "\n\n"
        "Rules. You may only look at things on this run. If your looking finds anything at all "
        "since then, even one email, and even if it looks unimportant, that is news: reply with the "
        "message to send, saying who each email is from and what it is about. Plain text, short, "
        "the most important thing first. They decide what matters, not you. Reply with the single "
        "word NOTHING only when your looking finds nothing since then, and then no message is sent."
    )


def run_due(now=None, ask=None, send=None):
    """Run every routine whose time has come. Returns what was told to whom."""
    from agent import reply
    from model import ask_model
    from telegram import send_message
    from tools import TOOLS

    now = now or datetime.now()
    ask, send = ask or ask_model, send or send_message
    looking = [tool for tool in TOOLS if tool["name"] in LOOKING_TOOLS]
    told = []
    for routine in due(now):
        words = briefing(routine, now)
        # Mark it as run first, so a failure cannot make it retry (and cost money) every time round.
        all_routines = load_routines()
        for saved in all_routines:
            if saved["id"] == routine["id"]:
                saved["last_run"] = now.isoformat(timespec="seconds")
        save_routines(all_routines)
        try:
            answer = reply([{"role": "user", "content": words}], ask=ask, tools=looking,
                           context={"chat_id": routine["chat_id"], "sender": routine["by"]})
        except Exception as problem:
            print("Routine", routine["id"], "failed this time:", type(problem).__name__)
            continue
        if not answer or answer.strip().upper().startswith("NOTHING"):
            # Said in the gateway's window, so a quiet run can be told apart from one that never ran.
            print("Routine", routine["id"], "ran at", now.strftime("%H:%M") + ": nothing new, so no message was sent.")
            continue
        send(routine["chat_id"], answer)
        told.append({"chat_id": routine["chat_id"], "answer": answer,
                     "said": "(Routine " + str(routine["id"]) + ", " + timing(routine) + ": " + routine["instruction"] + ")"})
    return told
