"""The family facts: lasting things Buddy should always know about each person.

Allergies and health, food, likes and dislikes, standing habits. Each fact
belongs to one person (or to the whole family), has a kind, and has a short tag
that never changes. The tag is how Buddy and the app point at a fact, so a fact
changed by one can't be mistaken for another.

Saved as a list in memory.json. Grown-ups read and change it in the app
(Me, then About the family); Buddy changes it with its remember and forget tools.
The facts are put in front of Buddy on every message, so a change made in the
app is what Buddy uses next.

This file knows nothing about AI. remember and forget answer with a plain
sentence, because the model reads that sentence.
"""

import os
import re
import threading
import uuid
from datetime import datetime

import paths
import store

# Where the facts are saved, and where they were kept before (one plain line each).
MEMORY_FILE = paths.data("memory.json")
OLD_FILE = paths.data("memory.md")

# The kinds of fact, and how each is shown.
KINDS = {"health": "Health", "food": "Food", "likes": "Likes and dislikes", "other": "Other"}
# The "person" for facts about everyone.
EVERYONE = "Whole family"
# Limits, on purpose. The facts are sent with every message, so they must stay
# short. A limit also forces the question: is this really worth keeping?
MAX_FACTS = 80
MAX_LETTERS = 200
MAX_NAME = 40

# The app's door and the chats run side by side. One lock, so two changes at the
# same moment can't overwrite each other.
_lock = threading.RLock()


def one_line(text):
    """Squeeze words onto one line: no line breaks, no doubled spaces."""
    return " ".join(str(text or "").split())


def _now():
    return datetime.now().isoformat(timespec="seconds")


def _move_old_notes_over():
    """Once: turn the old memory.md lines into facts, then keep that file as memory.md.old.

    A line starting with a short name and a colon ("Dadi: diabetic") goes to that
    person; anything else goes to the whole family. All start as kind "other".
    """
    text = store.read_text(OLD_FILE)
    if text is None:
        return
    facts = []
    for line in text.splitlines():
        line = one_line(line).removeprefix("- ").strip()
        if not line:
            continue
        person, words = EVERYONE, line
        match = re.match(r"^([^:]{1,25}):\s*(.+)$", line)
        if match and len(match.group(1).split()) <= 3:
            person, words = match.group(1).strip(), match.group(2).strip()
        words = words[:1].upper() + words[1:]
        facts.append({"id": _new_id(facts), "person": person, "kind": "other",
                      "text": words[:MAX_LETTERS], "by": "buddy", "at": _now()})
    store.write_json(MEMORY_FILE, facts[:MAX_FACTS])
    os.replace(OLD_FILE, OLD_FILE + ".old")


def facts():
    """Every saved fact, in the order saved. No file yet means none."""
    with _lock:
        if not os.path.exists(MEMORY_FILE):
            _move_old_notes_over()
        saved = store.read_json(MEMORY_FILE, list)
        return saved if isinstance(saved, list) else []


def notes():
    """Just the words of every fact, in order."""
    return [f["text"] for f in facts()]


def _new_id(existing):
    taken = {f["id"] for f in existing}
    while True:
        tag = uuid.uuid4().hex[:6]
        if tag not in taken:
            return tag


def _clean(person, kind, text):
    """Check one fact's parts. Returns them tidied, or raises ValueError with a plain reason."""
    person = one_line(person)[:MAX_NAME] or EVERYONE
    if person.lower() == EVERYONE.lower():
        person = EVERYONE
    kind = one_line(kind).lower()
    if kind not in KINDS:
        raise ValueError("pick a kind: " + ", ".join(KINDS))
    text = one_line(text)
    if not text:
        raise ValueError("type the fact")
    if len(text) > MAX_LETTERS:
        raise ValueError("that fact is too long (the limit is " + str(MAX_LETTERS) + " letters), say it more briefly")
    return person, kind, text


def _find(saved, fact_id):
    return next((f for f in saved if f["id"] == str(fact_id or "").strip().strip("[]")), None)


def add(person, kind, text, by):
    """Save a new fact. Returns it."""
    person, kind, text = _clean(person, kind, text)
    with _lock:
        saved = facts()
        if len(saved) >= MAX_FACTS:
            raise ValueError(
                "the list is full (" + str(MAX_FACTS) + " facts), change or delete one that matters less first"
            )
        fact = {"id": _new_id(saved), "person": person, "kind": kind, "text": text, "by": by, "at": _now()}
        saved.append(fact)
        store.write_json(MEMORY_FILE, saved)
        return fact


def edit(fact_id, changes, by):
    """Change a fact's person, kind or text (only the ones given). Returns it."""
    with _lock:
        saved = facts()
        fact = _find(saved, fact_id)
        if fact is None:
            raise LookupError("no such fact")
        person, kind, text = _clean(
            changes.get("person", fact["person"]), changes.get("kind", fact["kind"]), changes.get("text", fact["text"])
        )
        fact.update(person=person, kind=kind, text=text, by=by, at=_now())
        store.write_json(MEMORY_FILE, saved)
        return fact


def remove(fact_id):
    """Delete a fact. Returns the fact that was removed."""
    with _lock:
        saved = facts()
        fact = _find(saved, fact_id)
        if fact is None:
            raise LookupError("no such fact")
        saved.remove(fact)
        store.write_json(MEMORY_FILE, saved)
        return fact


def as_text():
    """The facts for Buddy: grouped by person, each with its tag. Empty when there are none."""
    groups = {}
    for fact in facts():
        groups.setdefault(fact["person"], []).append(fact)
    # The whole family's facts last, like in the app.
    order = sorted(groups, key=lambda name: name == EVERYONE)
    lines = []
    for name in order:
        lines.append(name)
        for fact in groups[name]:
            lines.append("- [" + fact["id"] + "] " + KINDS.get(fact["kind"], "Other") + ": " + fact["text"])
    return "\n".join(lines)


def _tags():
    saved = facts()
    if not saved:
        return "There are no facts yet."
    return "The facts are: " + " | ".join("[" + f["id"] + "] " + f["person"] + ": " + f["text"] for f in saved)


def remember(person, kind, text, replaces=None):
    """Buddy saves a fact. With `replaces` (a tag), it takes that fact's place."""
    try:
        if replaces:
            with _lock:
                old = _find(facts(), replaces)
                if old is None:
                    return "No fact has the tag '" + one_line(replaces) + "'. Nothing was changed. " + _tags()
                before = old["text"]
                fact = edit(replaces, {"person": person, "kind": kind, "text": text}, "buddy")
            return "Changed '" + before + "' to '" + fact["text"] + "' (" + fact["person"] + ")."
        wanted = one_line(text).lower()
        same = next((f for f in facts() if f["text"].lower() == wanted
                     and f["person"].lower() == one_line(person).lower()), None)
        if same:
            return "Already saved: [" + same["id"] + "] " + same["text"]
        fact = add(person, kind, text, "buddy")
        return "Remembered for " + fact["person"] + ": " + fact["text"]
    except ValueError as problem:
        return "Nothing was saved: " + str(problem) + "."


def forget(fact_id):
    """Buddy removes the fact with this tag."""
    try:
        fact = remove(fact_id)
    except LookupError:
        return "No fact has the tag '" + one_line(fact_id) + "'. Nothing was changed. " + _tags()
    return "Forgot (" + fact["person"] + "): " + fact["text"]
