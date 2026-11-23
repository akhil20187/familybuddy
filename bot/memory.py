"""The family notes: lasting facts the bot should always know.

Who is in the family, their health and food preferences, standing habits.
One fact per line, in a plain file you can open and edit by hand.

This file knows nothing about AI. Each action returns a plain sentence
saying what happened, because the model will read that sentence.
The difference from lists: a list is looked up when needed, but these
notes are put in front of the model on every single message.
"""

# Where the notes are saved.
MEMORY_FILE = "memory.md"
# Limits, on purpose. The notes are sent with every message, so they must stay
# short. A limit also forces the question: is this really worth keeping?
MAX_NOTES = 40
MAX_LETTERS = 200


def notes():
    """Every saved fact, in order. No file yet means no notes."""
    try:
        with open(MEMORY_FILE) as f:
            lines = f.read().splitlines()
    except FileNotFoundError:
        return []
    # Skip blank lines, and drop a leading dash in case someone typed a bullet list.
    cleaned = [line.strip().removeprefix("- ").strip() for line in lines]
    return [line for line in cleaned if line]


def as_text():
    """The notes as a dashed list, ready to show the model. Empty when there are none."""
    return "\n".join("- " + fact for fact in notes())


def save(facts):
    """Write the notes back to the file, one per line."""
    with open(MEMORY_FILE, "w") as f:
        f.write("".join(fact + "\n" for fact in facts))


def one_line(text):
    """Squeeze a fact onto one line: no line breaks, no doubled spaces."""
    return " ".join(str(text or "").split())


def find(facts, words):
    """The position of the note that says `words`, ignoring capitals. None if no note does.

    We point at a note by its words, not by a line number. Numbers shift when a
    line is removed, so a number could quietly land on the wrong fact.
    """
    wanted = one_line(words).removeprefix("- ").lower()
    for position, fact in enumerate(facts):
        if fact.lower() == wanted:
            return position
    return None


def not_found(words, facts):
    """What to say when asked about a note that is not there. Shows the real notes."""
    current = "The notes are: " + " | ".join(facts) if facts else "There are no notes yet."
    return "No note says '" + one_line(words) + "'. Nothing was changed. " + current


def remember(fact, replaces=None):
    """Save a fact. With `replaces`, it takes the place of that older note."""
    fact = one_line(fact)
    if not fact:
        return "Nothing to remember."
    if len(fact) > MAX_LETTERS:
        return "That is too long to save (the limit is " + str(MAX_LETTERS) + " letters). Say it more briefly."

    facts = notes()
    if replaces:
        position = find(facts, replaces)
        if position is None:
            return not_found(replaces, facts)
        old = facts[position]
        facts[position] = fact
        save(facts)
        return "Changed '" + old + "' to '" + fact + "'."

    if find(facts, fact) is not None:
        return "Already in the notes: " + fact
    if len(facts) >= MAX_NOTES:
        return (
            "The notes are full (" + str(MAX_NOTES) + " lines). Nothing was saved. "
            "Replace or forget a note that matters less, then try again."
        )
    facts.append(fact)
    save(facts)
    return "Remembered: " + fact


def forget(words):
    """Remove the note that says `words`."""
    facts = notes()
    position = find(facts, words)
    if position is None:
        return not_found(words, facts)
    old = facts.pop(position)
    save(facts)
    return "Forgot: " + old
