"""Compare models: the same five tries on Claude and on Sarvam.

Run it with:

    .venv/bin/python lessons/11_compare_models.py

Each try starts a fresh chat with made-up lists and notes in a throwaway
folder, so your real lists, notes and chats are never touched.
It calls both models several times, so it costs a little.

For each try it prints what the model replied, whether it did the right
thing, how long it took and how many round trips to the model it needed.
"""

import os
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import agent
import chatlog
import lists
import memory
import model
import reminders
import sarvam_model

NOTES = "- Family of 4: Asha, Ravi, Meera (9), Nani (72)\n- Nani is diabetic\n- Meera has a peanut allergy\n"


def saved(path):
    """Everything in one of the throwaway files, in small letters. Empty if it was never made."""
    try:
        return open(path).read().lower()
    except FileNotFoundError:
        return ""


# Each try: a name, what happens first (if anything), what the person says,
# and a test of the files afterwards. A test of None means: read the reply yourself.
TRIES = [
    ("Add to a list", None,
     "add milk and atta to the groceries",
     lambda: "milk" in saved(lists.LISTS_FILE) and "atta" in saved(lists.LISTS_FILE)),
    ("Save a lasting fact without being asked", None,
     "Ravi has stopped eating onion and garlic",
     lambda: "onion" in saved(memory.MEMORY_FILE)),
    ("Set a reminder without being asked, and not save it as a note", None,
     "the plumber is coming on Thursday at 11",
     lambda: "plumber" in saved(reminders.REMINDERS_FILE) and "plumber" not in saved(memory.MEMORY_FILE)),
    ("Two steps in one message", "add milk to the groceries",
     "take milk off the groceries and add curd",
     lambda: "curd" in saved(lists.LISTS_FILE) and "milk" not in saved(lists.LISTS_FILE)),
    ("Use the notes when suggesting food (read the reply yourself)", None,
     "suggest a snack for Meera and a dessert for Nani",
     None),
]


def one_try(ask, first, said, test):
    """Run one try in a fresh throwaway folder. Returns (reply, passed, seconds, round trips)."""
    with tempfile.TemporaryDirectory() as folder:
        lists.LISTS_FILE = folder + "/lists.json"
        lists.OLD_GROCERY_FILE = folder + "/groceries.json"
        reminders.STATE_FILE = folder + "/state.json"
        reminders.REMINDERS_FILE = folder + "/reminders.json"
        memory.MEMORY_FILE = folder + "/memory.md"
        chatlog.CHATS_FILE = folder + "/chats.json"
        open(memory.MEMORY_FILE, "w").write(NOTES)

        context = {"chat_id": 111, "sender": "Asha"}
        messages = []
        if first:
            messages.append({"role": "user", "content": "Asha: " + first})
            agent.reply(messages, ask=ask, context=context)
        messages.append({"role": "user", "content": "Asha: " + said})
        stats = {}
        started = time.time()
        try:
            answer = agent.reply(messages, ask=ask, context=context, stats=stats)
        except Exception as problem:
            return "(failed: " + type(problem).__name__ + ": " + str(problem)[:200] + ")", False, time.time() - started, stats.get("rounds", 0)
        passed = None if test is None else bool(test())
        return answer, passed, time.time() - started, stats["rounds"]


def main():
    os.environ["MODEL_PROVIDER"] = "claude"  # so model.ask_model below always means Claude
    models = [("Claude", model.ask_model), ("Sarvam " + sarvam_model.chosen_model(), sarvam_model.ask)]
    score = {name: [0, 0.0] for name, _ in models}

    for title, first, said, test in TRIES:
        print("=" * 70)
        print(title)
        print('You: "' + said + '"')
        for name, ask in models:
            answer, passed, seconds, rounds = one_try(ask, first, said, test)
            verdict = {True: "PASS", False: "FAIL", None: "you judge"}[passed]
            print()
            print("  {}  [{}]  {:.1f}s, {} round trip(s)".format(name, verdict, seconds, rounds))
            print("  " + answer.replace("\n", "\n  "))
            score[name][0] += 1 if passed else 0
            score[name][1] += seconds

    print("=" * 70)
    scored = len([t for t in TRIES if t[3] is not None])
    for name, (passes, seconds) in score.items():
        print("{}: {} of {} passed, {:.0f}s in total.".format(name, passes, scored, seconds))


if __name__ == "__main__":
    main()
