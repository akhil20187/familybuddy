"""A second model: Sarvam. This file is a translator.

The rest of the program speaks one "house" format, the one Claude uses.
Sarvam speaks a different one (the same style OpenAI uses). So this file:

  1. rewrites our conversation and tools into Sarvam's format,
  2. sends them,
  3. rewrites Sarvam's reply back into the house format.

Nothing else in the program knows or cares which model answered.
To use it, put MODEL_PROVIDER=sarvam in the .env file (see model.py).

What Sarvam does not get here: web search, which in this project is run by Claude's maker.
"""

import json
import os
import sys
from types import SimpleNamespace

from dotenv import load_dotenv
from sarvamai import SarvamAI

# Which model Sarvam should run. Gemma 4 is the default because, in our tries, it was
# the one that reliably used the look_back tool. To pick another, put a line like
# SARVAM_MODEL=sarvam-105b in the .env file. The choices we know of:
#   gemma4                      looks things up, quick
#   sarvam-105b                 looks things up when thinking is on, slower
#   sarvam-105b-conversations   quickest, but in our tries it did not look things up
DEFAULT_MODEL = "gemma4"


def chosen_model():
    """The model named in .env, or Gemma 4 if none is named."""
    load_dotenv()
    return os.environ.get("SARVAM_MODEL", "").strip() or DEFAULT_MODEL


def connect():
    """Open the connection to Sarvam, using the key from the .env file."""
    load_dotenv()
    key = os.environ.get("SARVAM_API_KEY")
    if not key:
        sys.exit("No Sarvam key found. Paste your key into the .env file after SARVAM_API_KEY=")
    return SarvamAI(api_subscription_key=key)


def part(piece, name, default=None):
    """Read one field from a piece of a message, whether it is a dict or an object."""
    if isinstance(piece, dict):
        return piece.get(name, default)
    return getattr(piece, name, default)


def tools_for_sarvam(tools):
    """Our tool descriptions, rewritten in Sarvam's format."""
    rewritten = []
    for tool in tools or []:
        if "input_schema" not in tool:
            continue  # web search and other tools that only Claude's maker can run
        rewritten.append({"type": "function", "function": {
            "name": tool["name"],
            "description": tool.get("description", ""),
            "parameters": tool["input_schema"],
        }})
    return rewritten


def messages_for_sarvam(messages):
    """Our conversation, rewritten in Sarvam's format."""
    from model import SYSTEM_PROMPT  # here, not at the top, because model.py also uses this file

    rewritten = [{"role": "system", "content": SYSTEM_PROMPT + " Web search is not available right now."}]
    for message in messages:
        role, content = message["role"], message["content"]
        if isinstance(content, str):
            rewritten.append({"role": role, "content": content})
            continue

        # Otherwise the message is a list of pieces: text, tool requests or tool results.
        words = "".join(part(piece, "text", "") for piece in content if part(piece, "type") == "text")
        if role == "assistant":
            said = {"role": "assistant", "content": words}
            requests = [
                {"id": part(piece, "id"), "type": "function", "function": {
                    "name": part(piece, "name"), "arguments": json.dumps(part(piece, "input"))}}
                for piece in content if part(piece, "type") == "tool_use"
            ]
            if requests:
                said["tool_calls"] = requests
            rewritten.append(said)
            continue

        # A message from our side: each tool result becomes its own message.
        for piece in content:
            if part(piece, "type") == "tool_result":
                rewritten.append({"role": "tool", "tool_call_id": part(piece, "tool_use_id"),
                                  "content": str(part(piece, "content", ""))})
        if words:
            rewritten.append({"role": role, "content": words})
    return rewritten


def reply_in_house_format(response):
    """Sarvam's reply, rewritten to look like the replies the rest of the program expects."""
    choice = response.choices[0]
    pieces = []
    if choice.message.content:
        pieces.append(SimpleNamespace(type="text", text=choice.message.content))
    for request in choice.message.tool_calls or []:
        try:
            details = json.loads(request.function.arguments)
        except (TypeError, ValueError):
            details = {}  # the tool will complain, and the model gets a chance to try again
        pieces.append(SimpleNamespace(type="tool_use", id=request.id, name=request.function.name, input=details))

    if choice.message.tool_calls:
        stop_reason = "tool_use"
    elif choice.finish_reason == "length":
        stop_reason = "max_tokens"
    else:
        stop_reason = "end_turn"

    # Sizes, under the same names Claude uses, so the timer reads both the same way.
    sent = getattr(response.usage, "prompt_tokens", 0) or 0
    cached = getattr(getattr(response.usage, "prompt_tokens_details", None), "cached_tokens", 0) or 0
    usage = SimpleNamespace(input_tokens=sent - cached, cache_read_input_tokens=cached, cache_creation_input_tokens=0)
    return SimpleNamespace(stop_reason=stop_reason, content=pieces, usage=usage)


def ask(messages, tools=None):
    """Send the conversation so far to Sarvam and return its reply in the house format."""
    request = {"model": chosen_model(), "messages": messages_for_sarvam(messages)}
    rewritten_tools = tools_for_sarvam(tools)
    if rewritten_tools:
        request["tools"] = rewritten_tools
    # completions_v2 is Sarvam's newer chat call. It is the one that offers Gemma 4.
    return reply_in_house_format(connect().chat.completions_v2(**request))
