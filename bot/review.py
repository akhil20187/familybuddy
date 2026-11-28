"""The scheduled check-in: the agent wakes itself up.

Everything so far started with a person sending a message. Here a timer
starts the loop instead. Once a day the program shows the model all the
lists and reminders and asks: is anything worth telling the family?
Most days the right answer is to stay silent.

This is the same loop as always. The only new thing is who starts it.
"""

from datetime import datetime

import lists
import sharing
import reminders
from agent import reply
from model import ask_model
from deliver import send_message
from telegram import allowed_ids
from tools import TOOLS

# Run the check-in at or after this hour of the day (24-hour clock).
CHECK_IN_HOUR = 19
# How many of its own past messages the agent is shown, so it does not repeat itself.
REMEMBER_LAST = 10

# Nobody is watching a check-in, so it may only look at things and set reminders.
# It cannot add or remove list items, cancel reminders, or search the web.
# That way a mistake, or misleading text from the internet, cannot damage the lists.
CHECK_IN_TOOLS = [
    tool for tool in TOOLS
    if tool["name"] in {"show_lists", "show_list", "set_reminder", "show_reminders"}
]

INSTRUCTIONS = (
    "This is your scheduled check-in. Nobody has sent you a message. You have woken up by "
    "yourself to look over the family's lists and decide whether anything is worth telling them.\n\n"
    "Things that can be worth a message: something that has sat on a list for a long time, "
    "something dated that has no reminder, things that could be done in one trip or one phone call, "
    "or a useful offer of help such as finding a number.\n\n"
    "Rules. The family already gets a morning summary of items due within a week, so do not repeat "
    "that. Do not repeat anything you said at a recent check-in unless something has changed. "
    "You may set reminders, but do not change the lists. Most days nothing is worth saying, and "
    "an assistant that nags gets ignored. If there is nothing worth saying, reply with the single "
    "word NOTHING. Otherwise reply with the message to send: plain text, at most three sentences."
)


def briefing(now):
    """Everything the model needs to see to make its decision, as text."""
    lines = [INSTRUCTIONS, "", "It is now " + reminders.friendly(now) + ".", "", "The lists:"]

    # Only family lists: the check-in goes to everyone, and private lists stay private.
    all_lists = {n: e for n, e in lists.load_all().items() if sharing.people_of(n) is None}
    if not all_lists:
        lines.append("(no lists yet)")
    for list_name, entries in all_lists.items():
        lines.append(list_name + ":")
        for item in entries:
            lines.append("- " + lists.label(item) + ", added " + str(item.get("added")))

    lines += ["", reminders.show_reminders(), "", "What you said at recent check-ins:"]
    said = reminders.read_state().get("check_in_messages", [])
    lines += ["- " + entry["day"] + ": " + entry["text"] for entry in said] or ["(nothing yet)"]
    return "\n".join(lines)


def check_in(now=None, ask=ask_model, send=send_message):
    """Run one check-in right now. Returns how many people were messaged."""
    now = now or datetime.now()
    people = allowed_ids()
    if not people:
        return 0

    # Start a fresh conversation whose first "message" is the briefing.
    # Reminders the model sets here go to the first person on the allowed list.
    messages = [{"role": "user", "content": briefing(now)}]
    answer = reply(
        messages, ask=ask, context={"chat_id": people[0], "sender": "the family"}, tools=CHECK_IN_TOOLS
    )

    if not answer or answer.strip().upper().startswith("NOTHING"):
        return 0

    for person in people:
        send(person, answer)

    # Remember what was said, so tomorrow's check-in does not repeat it.
    said = reminders.read_state().get("check_in_messages", [])
    said.append({"day": now.date().isoformat(), "text": answer})
    reminders.update_state(check_in_messages=said[-REMEMBER_LAST:])
    return len(people)


def check_in_if_due(now=None, ask=ask_model, send=send_message):
    """Run the check-in if it is time and it has not run today. The gateway calls this often."""
    now = now or datetime.now()
    today = now.date().isoformat()
    if now.hour < CHECK_IN_HOUR or reminders.read_state().get("last_check_in") == today:
        return 0
    # Mark it done first, so a failure cannot make it retry (and cost money) every 30 seconds.
    reminders.update_state(last_check_in=today)
    return check_in(now, ask=ask, send=send)
