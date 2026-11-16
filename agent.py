"""The agent: the loop from lesson 3, joined to the real tools from lesson 4.

Run it with:  .venv/bin/python agent.py
"""

from model import ask_model, briefing, prompt_size
from tools import NOTE_TOOLS, OUTSIDE_TEXT_TOOLS, TOOLS, run_tool

# A safety limit, so a confused model can never go round forever.
MAX_ROUNDS = 10
# The kinds of reply pieces that mean the model used web search.
WEB_BLOCKS = {"server_tool_use", "web_search_tool_result"}


def reply(messages, ask=ask_model, context=None, tools=None, stats=None):
    """Take the conversation so far, run the loop, and return the agent's reply.

    `messages` is changed as we go, so the chat remembers earlier turns.
    `ask` is how we reach the model. The checks swap in a pretend one.
    `context` says which chat and person this is, for tools that need to know.
    `tools` is which tools the model may use this time. Left out, it gets all of them.
    `stats`, if given, is filled in with how the turn went: how many round trips
    to the model, how much was sent on the last one, and how much came from the cache.
    """
    stats = {} if stats is None else stats
    stats.update({"rounds": 0, "sent": 0, "from_cache": 0})
    tools = TOOLS if tools is None else tools
    offered = {tool["name"] for tool in tools}

    # Tell the model the time and the family notes, right after the person's message.
    messages.append(briefing(messages))

    # Becomes True once the model has read anything from the web during this turn.
    searched_web = False

    for round_number in range(MAX_ROUNDS):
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
            return "".join(block.text for block in response.content if block.type == "text").strip()

        # Run every tool the model asked for and collect the results.
        results = []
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
                    "Error: the family notes cannot be changed in a turn that used web search or read old chat. "
                    "If a family member asked for this, tell them to send it again as its own message."
                )
                result["is_error"] = True
                results.append(result)
                continue
            if block.name in OUTSIDE_TEXT_TOOLS:
                # Our own web search brings in a web page's words, and old chat can hold text
                # that first came from one. So these lock the notes too.
                searched_web = True
            try:
                result["content"] = run_tool(block.name, block.input, context)
            except Exception as problem:
                # Tell the model the tool failed, so it can explain or try again.
                result["content"] = "Error: " + str(problem)
                result["is_error"] = True
            results.append(result)

        # Send all the results back in one message, then go round again.
        messages.append({"role": "user", "content": results})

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
