"""The agent: the loop from lesson 3, joined to the real tools from lesson 4.

Run it with:  .venv/bin/python agent.py
"""

import re
import json

from model import ask_model, briefing, prompt_size
from plan import Plan
import approvals
from attachments import FOLLOW_UPS, carries_attachment, drop_attachments
from tools import (LONG_JOB_TOOLS, NOTE_TOOLS, OUTSIDE_TEXT_TOOLS, PRIVATE_TEXT_TOOLS, STANDING_TOOLS, TOOLS,
                   WAYS_OUT, needs_yes, run_tool)

# A safety limit, so a confused model can never go round forever.
MAX_ROUNDS = 10
# A real website can need more steps than that. A message in which the browser is used
# may take this many round trips in all, counted from its start. So may one that uses a
# server whose jobs are long, such as the phone (see LONG_JOB_SERVERS in tools.py).
BROWSING_ROUNDS = 35
# Before it browses, the model must write a plan (see plan.py). A reply that comes while a
# step of the plan is still open is held back, and the model is told which steps are open.
# After this many pushes the reply goes out anyway, with a line saying what was not finished.
PLAN_PUSHES = 2
# A model can get caught taking the same step and getting the same answer, over and over.
# On the third time it is told so. On the fifth the turn is ended.
SAME_STEP_WARNING = 3
SAME_STEP_LIMIT = 5
# In the browser, only steps that just look at the page count as repeats. A step that acts
# (click, type, press, drag, scroll) changes the page even when the words that come back are
# the same: choosing the arrow tool five times to draw five arrows is not going in circles.
ONLY_LOOKS = {"read", "look", "find", "see"}
# The kinds of reply pieces that mean the model used web search.
WEB_BLOCKS = {"server_tool_use", "web_search_tool_result"}


# The most pictures of a page the model may be given while working on one message.
MAX_PICTURES = 12
# What an old picture is replaced with, once a newer one arrives or the turn is over.
PICTURE_GONE = "(A picture of the page was here. It is no longer shown.)"


def is_picture(piece):
    return isinstance(piece, dict) and piece.get("type") == "image"


def drop_pictures(messages):
    """Take every picture out of the tool results in a conversation, leaving a short note.

    A picture is sent to the model again on every later step, which costs each time, and
    an old one shows a page that has since changed. Returns True if any were taken out.
    """
    dropped = False
    for message in messages:
        if not isinstance(message.get("content"), list):
            continue
        for result in message["content"]:
            if isinstance(result, dict) and isinstance(result.get("content"), list):
                if any(is_picture(piece) for piece in result["content"]):
                    dropped = True
                    result["content"] = [
                        {"type": "text", "text": PICTURE_GONE} if is_picture(piece) else piece
                        for piece in result["content"]
                    ]
    return dropped


# What an email's words are replaced with once the message that read them is over.
MAIL_GONE = ("(The words of an email were here. They are no longer shown. "
             "Search for or read the email again if you need them.)")


def drop_private_text(messages):
    """Take the words of every email out of a conversation, leaving a short note.

    The mail lock lasts for one message, but the chat is kept. An email is written by a
    stranger, so its words must not sit in the chat where they could still talk the model
    into opening a page after the lock has ended. The bot's own answers stay.
    Returns True if anything was taken out.
    """
    def part(piece, name):
        return piece.get(name) if isinstance(piece, dict) else getattr(piece, name, None)

    asked = set()
    for message in messages:
        if message.get("role") == "assistant" and isinstance(message.get("content"), list):
            asked |= {part(piece, "id") for piece in message["content"]
                      if part(piece, "type") == "tool_use" and part(piece, "name") in PRIVATE_TEXT_TOOLS}
    dropped = False
    for message in messages:
        if not isinstance(message.get("content"), list):
            continue
        for result in message["content"]:
            if (isinstance(result, dict) and result.get("type") == "tool_result"
                    and result.get("tool_use_id") in asked and result.get("content") != MAIL_GONE):
                result["content"] = MAIL_GONE
                dropped = True
    return dropped


def clear_thinking(messages):
    """Remove the model's private working-out from every earlier reply in a conversation.

    Claude ties each piece of its working-out to the conversation exactly as it stood.
    Change anything earlier and Claude's service refuses the request. Removing ALL of the
    working-out at once is allowed, so that is what we do whenever we change the past.
    """
    for message in messages:
        if message.get("role") == "assistant" and isinstance(message.get("content"), list):
            kept = [piece for piece in message["content"]
                    if getattr(piece, "type", None) not in ("thinking", "redacted_thinking")
                    and not (isinstance(piece, dict) and piece.get("type") in ("thinking", "redacted_thinking"))]
            message["content"] = kept or [{"type": "text", "text": "(no words)"}]


# A small model sometimes writes "Let me add this to your cart!" as its whole reply and never
# asks for the tool. These are the wordings that give such a reply away. It is a rough test
# on purpose: a wrong catch costs one extra round trip, and it is made once per message.
PROMISE = re.compile(
    r"\b(let me|i['’]ll|i will|i am going to|i['’]m going to)\s+(now\s+|just\s+|quickly\s+|go\s+and\s+)?"
    r"(search|add|look|find|check|fetch|get|show|update|put|remove|clear|open|pull|grab)\b", re.IGNORECASE)
# Only the end of a reply counts. "Let me show you the options" followed by the options is fine.
PROMISE_TAIL = 200


def only_promises(answer):
    """Whether a reply ends by saying it is about to do something, instead of having done it."""
    return bool(PROMISE.search(answer[-PROMISE_TAIL:]))


def reply(messages, ask=ask_model, context=None, tools=None, stats=None, outside_text=False):
    """Take the conversation so far, run the loop, and return the agent's reply.

    `messages` is changed as we go, so the chat remembers earlier turns.
    `ask` is how we reach the model. The checks swap in a pretend one.
    `context` says which chat and person this is, for tools that need to know.
    `tools` is which tools the model may use this time. Left out, it gets all of them.
    `stats`, if given, is filled in with how the turn went: how many round trips
    to the model, how much was sent on the last one, and how much came from the cache.
    `outside_text` says the conversation already holds fresh words from an outside service
    (what a step sent back after the family said Yes), so the notes start out locked.
    """
    stats = {} if stats is None else stats
    stats.update({"rounds": 0, "sent": 0, "from_cache": 0})
    tools = TOOLS if tools is None else tools
    offered = {tool["name"] for tool in tools}

    # Pictures from earlier messages show pages as they were then. Take them out now, at
    # the start of a new message, which is the one moment it is safe to change the past.
    # The same moment is when the words of emails read earlier are taken out.
    # Files and photos the family sent stay for a few messages, then are taken out too.
    changed = [drop_pictures(messages), drop_private_text(messages), drop_attachments(messages[:-1], FOLLOW_UPS)]
    if any(changed):
        clear_thinking(messages)
    # Is a file or photo in the chat, from this message or a recent one? Anyone may have
    # made it, so while it is in front of the model it counts as outside text and as
    # private words, from the very start of the turn.
    sent_a_file = any(carries_attachment(message) for message in messages)
    # How many pictures this message has been given so far.
    pictures = 0

    # Tell the model the time and the family notes, right after the person's message.
    # A kid on the family iPad is not shown the family notes (they are for grown-ups).
    import vault
    who = (context or {}).get("sender_id")
    usable = vault.names() if who is not None and vault.may_use(who) and not (context or {}).get("kid") else []
    messages.append(briefing(messages, with_notes=not (context or {}).get("kid"), logins=usable))

    # Becomes True once the model has read anything from the web during this turn.
    searched_web = sent_a_file or outside_text

    # Becomes True once private words, such as the family's email, were read during this turn.
    # From then on every way out to the internet is refused (see WAYS_OUT in tools.py).
    read_private = sent_a_file
    if sent_a_file:
        # Claude also ties its working-out to the list of tools it was offered. That list
        # is about to get shorter, so working-out from before the file would be refused.
        # (When the file leaves and the list grows back, drop_attachments above clears it.)
        clear_thinking(messages)
        # Claude's own web search cannot be refused by this loop, so it is not offered.
        tools = [tool for tool in tools if tool.get("name") != "web_search"]
        offered = {tool["name"] for tool in tools}

    # Becomes True once the family has been sent a Yes/No question during this turn.
    asked_first = False
    # Becomes True once a reply that only promised work has been held back during this turn.
    nudged = False

    # Becomes True once the browser has been used during this turn.
    browsed = False
    # How many times each exact step has given each exact answer during this turn.
    times_seen = {}

    # The plan for this message, how many browser steps have worked so far,
    # and how many times a too-early reply has been held back.
    plan = Plan()
    work = 0
    pushes = 0
    # The last reply that was held back. If the model then gets stuck, this is sent,
    # so an answer it had already written is never lost.
    held = None

    def with_what_is_left(answer):
        still_open = plan.open_steps()
        if not still_open:
            return answer
        unfinished = "; ".join(step.split(": ", 1)[1] for step in still_open)
        return (answer + "\n\nI did not finish: " + unfinished + ".").strip()

    for round_number in range(BROWSING_ROUNDS):
        if round_number >= MAX_ROUNDS and not browsed:
            break
        response = ask(messages, tools=tools)
        stats["rounds"] += 1
        stats.update(prompt_size(response))
        if any(getattr(block, "type", "") in WEB_BLOCKS for block in response.content or []):
            searched_web = True

        # Two rare ways the model can stop without a usable answer.
        if response.stop_reason == "refusal":
            return "I can't help with that one."
        if response.stop_reason == "max_tokens":
            return "That answer got cut off. Try asking again."

        # Keep the model's reply in the conversation.
        messages.append({"role": "assistant", "content": response.content})

        # A web search can make the model pause part-way. Just ask it to carry on.
        if response.stop_reason == "pause_turn":
            continue

        # No tool requested means this is the final reply.
        if response.stop_reason != "tool_use":
            answer = "".join(block.text for block in response.content if block.type == "text").strip()
            if not nudged and only_promises(answer):
                # Not the final reply after all: it says work is about to happen, and stops.
                nudged = True
                held = answer
                messages.append({"role": "user", "content": (
                    "(A note from the program, not from the person. Your reply was not sent, because it "
                    "ends by saying you are about to do something, and then stops. Nobody will answer "
                    "that, so the step would never happen. If a step is still to be done, do it now "
                    "with a tool, then write your reply saying what happened. If everything is already "
                    "done, do not repeat any step: write your reply again, saying what was done.)")})
                continue
            still_open = plan.open_steps()
            if not still_open or asked_first:
                # Waiting for the family's Yes: the rest of the plan carries on once they answer.
                return answer
            if pushes < PLAN_PUSHES:
                # Not the final reply after all: the plan says there is more to do.
                pushes += 1
                held = answer
                plan.held_back = True
                messages.append({"role": "user", "content": (
                    "(A note from the program, not from the person. Your reply was not sent, because "
                    "these steps of your plan are still open:\n" + "\n".join(still_open) + "\n"
                    "Do each one with the browser and mark it done, or mark it could_not with the "
                    "reason. Then write your reply again.)")})
                continue
            # The model would not finish. Send what it has, and say so in words it cannot leave out.
            return with_what_is_left(answer)

        # Run every tool the model asked for and collect the results.
        results = []
        # Becomes True if a tool in this batch brings in outside text. The lock starts only
        # after the whole batch has run: the model chose every tool in the batch before it saw
        # any of their answers, so nothing that comes back could have talked it into a note.
        # (Claude's own web search is different: it searches and reads inside one reply, so
        # that case set the lock above, before this batch.)
        read_outside_text = False
        # The same for private words: the lock starts after the batch that read them.
        read_private_now = False
        # Browser steps that had worked before the model wrote this batch. A step of the plan
        # marked done in the same batch as its browsing was marked before the page was seen.
        work_before = work
        for block in response.content:
            if block.type != "tool_use":
                continue
            result = {"type": "tool_result", "tool_use_id": block.id}
            if block.name not in offered:
                # Never run a tool we did not offer this time, even if asked.
                result["content"] = "Error: that tool is not available right now."
                result["is_error"] = True
                results.append(result)
                continue
            if block.name in NOTE_TOOLS and searched_web:
                # Notes are trusted in every later chat, so a web page must never be
                # able to plant one. After a web search, the notes are locked for this turn.
                result["content"] = (
                    "Error: the family notes cannot be changed in a turn that used web search or the browser, "
                    "read old chat, used a tool from an outside server, or has a file or photo still in the chat. "
                    "If a family member asked for this, tell them to send it again as its own message."
                )
                result["is_error"] = True
                results.append(result)
                continue
            if block.name in STANDING_TOOLS and searched_web:
                # A routine keeps running by itself, so outside text must never be able to set one.
                result["content"] = (
                    "Error: a routine cannot be set, shown or stopped in a turn that read email, used web "
                    "search or the browser, read old chat, used a tool from an outside server, or has a file or photo still in the chat. "
                    "If a family member asked for this, tell them to send it again as its own message."
                )
                result["is_error"] = True
                results.append(result)
                continue
            if read_private and block.name in WAYS_OUT:
                # An email is written by a stranger. A web address or a search can carry
                # anything out, so after mail is read nothing leaves for the rest of this turn.
                result["content"] = (
                    "Error: the browser, web search and other outside tools cannot be used in a turn "
                    "that has read the family's email, or while a file or photo is still in the chat. Answer from what you have. If a family member "
                    "wants this looked up, tell them to ask for it as its own message."
                )
                result["is_error"] = True
                results.append(result)
                continue
            if block.name == "plan":
                # The plan lives in this loop, not in the tools file, because the loop enforces it.
                try:
                    result["content"] = plan.use(block.input, work_before)
                except ValueError as problem:
                    result["content"] = "Error: " + str(problem)
                    result["is_error"] = True
                results.append(result)
                continue
            if block.name == "browser" and "plan" in offered and not plan.made:
                result["content"] = (
                    "Error: make a plan first. Use the plan tool with action 'make': the goal, the "
                    "steps, and what your reply must contain. Then take this browser step again.")
                result["is_error"] = True
                results.append(result)
                continue
            if needs_yes(block.name, block.input) and not approvals.always_allowed(context, block.name, block.input):
                # A step that matters is never run on the model's say-so. It is set aside,
                # and the family is asked with Yes and No buttons (see approvals.py).
                if asked_first:
                    result["content"] = ("Error: one question at a time. The family has already been asked "
                                         "about a step in this message. Wait for their answer.")
                    result["is_error"] = True
                else:
                    try:
                        result["content"] = approvals.ask(context, block.name, block.input)
                        asked_first = True
                    except Exception as problem:
                        result["content"] = "Error: " + str(problem)
                        result["is_error"] = True
                results.append(result)
                continue
            if block.name == "browser" or block.name in LONG_JOB_TOOLS:
                # Working a phone takes many small steps too, so it gets the same longer limit.
                browsed = True
            if block.name in OUTSIDE_TEXT_TOOLS:
                # Our own web search brings in a web page's words, old chat can hold text that
                # first came from one, and an MCP server is an outside program.
                read_outside_text = True
            if block.name in PRIVATE_TEXT_TOOLS:
                read_private_now = True
            try:
                result["content"] = run_tool(block.name, block.input, context)
                if block.name == "browser":
                    work += 1
            except Exception as problem:
                # Tell the model the tool failed, so it can explain or try again.
                result["content"] = "Error: " + str(problem)
                result["is_error"] = True
            # The same step with the same answer, again? Asking once more cannot help.
            same = json.dumps([block.name, block.input, result["content"]], sort_keys=True, default=str)
            if block.name == "browser" and isinstance(block.input, dict) and block.input.get("action") not in ONLY_LOOKS:
                same = same + str(len(times_seen))  # never counted as a repeat
            times_seen[same] = times_seen.get(same, 0) + 1
            if times_seen[same] >= SAME_STEP_LIMIT:
                if held:
                    return with_what_is_left(held)
                return ("I got stuck: I kept taking the same step and getting the same answer. "
                        "Try asking in a different way.")
            if times_seen[same] >= SAME_STEP_WARNING:
                warning = (
                    "(You have now taken this exact step " + str(times_seen[same]) + " times and got "
                    "the same answer each time. Taking it again will not help. Take a different step, "
                    "or tell the person what you found and what you could not do.)"
                )
                if isinstance(result["content"], list):
                    result["content"] = result["content"] + [{"type": "text", "text": warning}]
                else:
                    result["content"] = str(result["content"]) + "\n\n" + warning
            if isinstance(result["content"], list) and any(is_picture(piece) for piece in result["content"]):
                # Earlier pictures cannot be taken out part-way through a message (see
                # clear_thinking), so they pile up. A limit keeps the cost down.
                if pictures >= MAX_PICTURES:
                    result["content"] = [
                        {"type": "text", "text": (
                            "(No picture this time: " + str(MAX_PICTURES) + " is the limit for one "
                            "message. Carry on with the written list, 'look' and 'read'.)")}
                        if is_picture(piece) else piece for piece in result["content"]
                    ]
                else:
                    pictures += 1
            results.append(result)

        if read_outside_text:
            searched_web = True
        if read_private_now and not read_private:
            read_private = True
            # Claude's own web search runs on Claude's side, where this loop cannot refuse
            # it. So it is no longer offered for the rest of this turn.
            tools = [tool for tool in tools if tool.get("name") != "web_search"]
            offered = {tool["name"] for tool in tools}

        # Send all the results back in one message, then go round again.
        messages.append({"role": "user", "content": results})

    if held:
        return with_what_is_left(held)
    return "I got stuck. Try saying that a different way."


def main():
    """Chat in the terminal. Type quit to stop."""
    print("Grocery agent ready. Type quit to stop.")
    messages = []
    while True:
        try:
            said = input("You:   ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            break
        if not said:
            continue
        if said.lower() == "quit":
            break
        messages.append({"role": "user", "content": said})
        print("Agent:", reply(messages))


if __name__ == "__main__":
    main()
