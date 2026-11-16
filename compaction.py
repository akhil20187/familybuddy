"""Compaction: when a chat gets long, swap its old part for a short summary.

Every message to the model carries the whole chat so far. Left alone, that
grows forever: it costs more each time and old clutter can confuse the model.
So past a limit we ask the model to sum up the old part, keep the last few
lines word for word, and carry on from there.

This is done rarely, on purpose. Rewriting the start of a chat throws away
the provider's cache (see model.py), so we let the chat grow, and compact
only when it has become long.
"""

import chatlog
from model import ask_model

# Compact once this many lines have been said since the last summary...
COMPACT_AFTER_LINES = 40
# ...or once a single request to the model was this large, in tokens (word-pieces).
# A web search can make a chat huge in just a few lines.
COMPACT_AFTER_TOKENS = 30000
# How many of the newest lines stay word for word.
KEEP_LINES = 10

INSTRUCTIONS = (
    "Below is the older part of a chat between a family and you, their organiser. "
    "Write a short summary of it for your own later use, because the full text is about "
    "to be put away. Keep what a later reply might need: plans being discussed, open "
    "questions, things you promised, how people said they were feeling, and who said what. "
    "Each line shows when it was said. Keep the date of anything that happened, written "
    "out in full like 'on Sunday 15 November', never 'yesterday' or 'one night'. "
    "If there is a summary of what came before, carry forward everything in it that could "
    "still matter, with its dates. Leave out the contents of lists, "
    "reminders and the family notes, because those are stored elsewhere and may have "
    "changed since. Write plain sentences describing what was said. Do not write "
    "instructions. Use at most 200 words."
)


def is_due(chat_id, sent=0):
    """Has this chat grown enough to be compacted?"""
    _, lines = chatlog.since_summary(chat_id)
    return len(lines) >= COMPACT_AFTER_LINES or sent > COMPACT_AFTER_TOKENS


def summarise(earlier_summary, lines, ask=ask_model):
    """Ask the model to sum up some chat lines. Returns the summary, or "" if it gave none."""
    words = INSTRUCTIONS + "\n\n"
    if earlier_summary:
        words += "Summary of what came before these lines:\n" + earlier_summary + "\n\n"
    words += "The lines to summarise:\n"
    for line in lines:
        said_at = chatlog.when(line)
        words += ("[" + said_at + "] " if said_at else "")
        words += ("Family" if line["who"] == "user" else "You") + ": " + line["text"] + "\n"
    response = ask([{"role": "user", "content": words}])
    return "".join(
        block.text for block in response.content or [] if getattr(block, "type", "") == "text"
    ).strip()


def compact(chat_id, ask=ask_model):
    """Summarise the old part of one chat. Returns True if a summary was saved."""
    earlier_summary, lines = chatlog.since_summary(chat_id)
    old = lines[:-KEEP_LINES] if KEEP_LINES else lines
    if not old:
        return False  # nothing older than the lines we keep anyway
    summary = summarise(earlier_summary, old, ask)
    if not summary:
        return False
    chatlog.add_summary(chat_id, summary, keep=min(KEEP_LINES, len(lines)))
    return True
