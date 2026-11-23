"""Compaction: watch a long chat get swapped for a short summary.

Run it with:

    .venv/bin/python lessons/09_compaction.py

It takes a made-up chat of 12 lines, asks the model to sum up the first 8,
and shows you what the model would be handed before and after.
This calls the model once, so it costs a little. It changes nothing.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import compaction

said = [
    ("user", "Asha: we might go to Coorg in December, maybe the 20th to the 24th"),
    ("bot", "Sounds lovely. Tell me when the dates are fixed and I will start a trip list."),
    ("user", "Asha: Ravi wants to drive but I would rather take the train"),
    ("bot", "Coorg has no station. A train to Mysuru and a taxi from there is a middle way."),
    ("user", "Asha: add milk and atta to the groceries"),
    ("bot", "Added milk and atta."),
    ("user", "Asha: Meera has a school play on the 12th, I must not forget"),
    ("bot", "I have set a reminder for 19:00 on the 11th."),
    ("user", "Asha: what should I cook tonight?"),
    ("bot", "How about dal, a vegetable and roti? It suits Nani too."),
    ("user", "Asha: ok. the dates are fixed now, 20th to 24th"),
    ("bot", "Great. I have started a trip list with bookings and packing."),
]
lines = [{"who": who, "text": text} for who, text in said]
keep = 4
old, recent = lines[:-keep], lines[-keep:]


def size(texts):
    return sum(len(text) for text in texts)


print("BEFORE: the model is handed all", len(lines), "lines,", size(l["text"] for l in lines), "letters.")
print()
print("Asking the model to sum up the first", len(old), "lines...")
summary = compaction.summarise(None, old)
print()
print("AFTER: the model is handed this instead.")
print("-" * 60)
print("[summary]", summary)
for line in recent:
    print("[" + line["who"] + "]", line["text"])
print("-" * 60)
print(size([summary] + [l["text"] for l in recent]), "letters.")
print()
print("Look for what the summary kept, and what it dropped.")
print("With a chat this short the summary may not even be smaller. It pays off on long chats.")
