"""One model: Claude. This file is the only one that talks to Claude.

The rest of the program speaks one "house" format, and it happens to be the
one Claude uses. So unlike sarvam_model.py there is nothing to translate here:
this file adds the key, the caching markers and the tool list, and sends.

To use it, leave MODEL_PROVIDER out of the .env file, or set it to claude (see model.py).
"""

import os
import sys

import anthropic
from dotenv import load_dotenv

# Which Claude model to use, and the most text one reply may contain.
MODEL = "claude-haiku-5-5"  # the default (fast and cheap); CLAUDE_MODEL (set from the app) can pick another
MAX_TOKENS = 16000

# Ask the provider to remember the start of each request for 5 minutes.
CACHE = {"type": "ephemeral"}

# Tools Claude is not shown. It has a web search of its own, built in and run by
# its maker (the last entry in tools.TOOLS), so it does not need ours as well.
NOT_FOR_CLAUDE = {"search_web"}


def ask(messages, tools=None):
    """Send the conversation so far to Claude and return its reply."""
    from model import SYSTEM_PROMPT  # here, not at the top, because model.py also uses this file

    # Read the .env file so the secret key becomes available to this program.
    load_dotenv()
    if not os.environ.get("ANTHROPIC_API_KEY"):
        sys.exit("No API key found. Paste your key into the .env file after ANTHROPIC_API_KEY=")

    # The client is our connection to Claude. It finds the key by itself.
    client = anthropic.Anthropic()

    request = {
        "model": os.environ.get("CLAUDE_MODEL", "").strip() or MODEL,
        "max_tokens": MAX_TOKENS,
        # Caching: the provider keeps the unchanged beginning of a request ready
        # for 5 minutes, so it is not read again at full price. It only works
        # while the beginning stays exactly the same, letter for letter.
        # This marker covers the tools and the standing instructions...
        "system": [{"type": "text", "text": SYSTEM_PROMPT, "cache_control": CACHE}],
        "messages": messages,
        # ...and this one covers the conversation, moving along as it grows.
        "cache_control": CACHE,
    }
    # How hard Claude thinks before it answers, if the app picked a level (otherwise Claude's default).
    effort = os.environ.get("AI_EFFORT", "").strip().lower()
    if effort in ("low", "medium", "high"):
        request["output_config"] = {"effort": effort}
    # Leave out the tools Claude does not need. This happens the same way on every
    # request, so the tools Claude sees never change and the caching above keeps working.
    tools = [tool for tool in tools or [] if tool.get("name") not in NOT_FOR_CLAUDE]
    # Only mention tools when we have some to offer.
    if tools:
        request["tools"] = tools

    return client.messages.create(**request)
