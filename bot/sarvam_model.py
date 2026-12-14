"""A second model: Sarvam. This file is a translator.

The rest of the program speaks one "house" format, the one Claude uses.
Sarvam speaks a different one (the same style OpenAI uses). So this file:

  1. rewrites our conversation and tools into Sarvam's format,
  2. sends them,
  3. rewrites Sarvam's reply back into the house format.

Nothing else in the program knows or cares which model answered.
To use it, put MODEL_PROVIDER=sarvam in the .env file (see model.py).

Web search: Claude's own search is run by Claude's maker, so Sarvam cannot have it.
Sarvam gets our search_web tool instead (see websearch.py), whenever it is on offer.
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


# Thinking before answering ("reasoning"). Gemma 4 can work a problem out in private
# before it replies. The choices are off, low, high and max: more thinking is slower.
# To change it, put a line like SARVAM_REASONING=off in the .env file.
DEFAULT_REASONING = "low"
REASONING_LEVELS = ("low", "high", "max")


def chosen_reasoning():
    """How hard the model should think: the level named in .env, or the default. Anything else means off."""
    load_dotenv()
    level = os.environ.get("SARVAM_REASONING", "").strip().lower() or DEFAULT_REASONING
    return level if level in REASONING_LEVELS else "off"


def connect():
    """Open the connection to Sarvam, using the key from the .env file."""
    load_dotenv()
    key = os.environ.get("SARVAM_API_KEY")
    if not key:
        sys.exit("No Sarvam key found. Paste your key into the .env file after SARVAM_API_KEY=")
    return SarvamAI(api_subscription_key=key)


# Goes with a picture, so the model does not take it for something the person sent.
PICTURE_NOTE = "(This picture came from the browser tool. It is not a message from the person.)"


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


def messages_for_sarvam(messages, can_search=False):
    """Our conversation, rewritten in Sarvam's format.

    `can_search` says whether a search tool is on offer this time. When it is not
    (the check-in, or a request with no tools), the model is told so, because the
    standing instructions talk about web search as if it were always there.
    """
    from model import SYSTEM_PROMPT  # here, not at the top, because model.py also uses this file

    instructions = SYSTEM_PROMPT if can_search else SYSTEM_PROMPT + " Web search is not available right now."
    rewritten = [{"role": "system", "content": instructions}]
    for message in messages:
        role, content = message["role"], message["content"]
        if isinstance(content, str):
            rewritten.append({"role": role, "content": content})
            continue

        # Otherwise the message is a list of pieces: text, tool requests or tool results.
        words = "".join(part(piece, "text", "") for piece in content if part(piece, "type") == "text")
        if role == "assistant":
            said = {"role": "assistant", "content": words}
            requests = []
            for piece in content:
                if part(piece, "type") != "tool_use":
                    continue
                request = {"id": part(piece, "id"), "type": "function", "function": {
                    "name": part(piece, "name"), "arguments": json.dumps(part(piece, "input"))}}
                # Gemini's sealed note for this request (see openai_style_model.py) goes back with it.
                if part(piece, "extra_content"):
                    request["extra_content"] = part(piece, "extra_content")
                requests.append(request)
            if requests:
                said["tool_calls"] = requests
            rewritten.append(said)
            continue

        # A message from our side: each tool result becomes its own message.
        pictures = []
        for piece in content:
            if part(piece, "type") == "tool_result":
                said = part(piece, "content", "")
                if isinstance(said, list):
                    # Words and a picture, from the browser's 'see' step. The words stay here.
                    pictures += [bit for bit in said if part(bit, "type") == "image"]
                    said = "\n".join(part(bit, "text", "") for bit in said if part(bit, "type") == "text")
                rewritten.append({"role": "tool", "tool_call_id": part(piece, "tool_use_id"), "content": str(said)})
        if pictures:
            # Tried with Sarvam: a picture inside the tool's own message made Gemma print its
            # working-out. So pictures go in a message of ours, after every answer of the batch.
            rewritten.append({"role": "user", "content": [{"type": "text", "text": PICTURE_NOTE}] + [
                {"type": "image_url", "image_url": {
                    "url": "data:" + part(picture, "source")["media_type"] + ";base64," + part(picture, "source")["data"]}}
                for picture in pictures
            ]})
        # A photo or a file the family sent sits beside their words, not inside a tool result.
        own_words = "\n\n".join(part(piece, "text", "") for piece in content if part(piece, "type") == "text")
        own_pictures = [piece for piece in content if part(piece, "type") == "image"]
        if own_pictures:
            rewritten.append({"role": role, "content": [{"type": "text", "text": own_words}] + [
                {"type": "image_url", "image_url": {
                    "url": "data:" + part(picture, "source")["media_type"] + ";base64," + part(picture, "source")["data"]}}
                for picture in own_pictures
            ]})
        elif own_words:
            rewritten.append({"role": role, "content": own_words})
    return rewritten


def follows_a_tool(message):
    """True if a message is a tool's answer, or the picture that came with one."""
    if message["role"] == "tool":
        return True
    content = message.get("content")
    return isinstance(content, list) and bool(content) and content[0].get("text") == PICTURE_NOTE


def reply_in_house_format(response):
    """Sarvam's reply, rewritten to look like the replies the rest of the program expects."""
    choice = response.choices[0]
    pieces = []
    # Only the answer is taken. The working-out arrives beside it, in its own field
    # (reasoning_content), and is left behind here so the family never sees it.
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
    rewritten_tools = tools_for_sarvam(tools)
    can_search = any(tool["function"]["name"] == "search_web" for tool in rewritten_tools)
    request = {"model": chosen_model(), "messages": messages_for_sarvam(messages, can_search)}
    if rewritten_tools:
        request["tools"] = rewritten_tools
    # Ask for thinking, except right after a tool result. We found that there Sarvam
    # writes the working-out into the answer itself, with nothing to tell the two apart.
    # So the model thinks before choosing a tool, and not while reading what the tool said.
    level = chosen_reasoning()
    if level != "off" and not follows_a_tool(request["messages"][-1]):
        request["reasoning_effort"] = level
    # completions_v2 is Sarvam's newer chat call. It is the one that offers Gemma 4.
    return reply_in_house_format(connect().chat.completions_v2(**request))
