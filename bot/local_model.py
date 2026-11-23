"""A third model: one that runs on this laptop. This file is a translator, like sarvam_model.py.

Claude and Sarvam do their thinking on somebody else's computers. A local model does it
here, so nothing the family says leaves the laptop, it costs nothing per message, and it
works with no internet. The price is that a model small enough for a laptop is much less
clever than the big ones.

The model is run by Ollama, a free program that keeps models on this computer and answers
at an address only this computer can reach. To use it:

    ollama pull lfm3                    fetch the model, once (about 1 GB)
    MODEL_PROVIDER=local                put this line in the .env file

LFM3 is a small model by Liquid AI, made for tools and agents. To try another model that
Ollama has, put a line like LOCAL_MODEL=gemma3 in the .env file.

What to keep in mind:

- Some local models can see pictures and some cannot. Ollama is asked which kind this
  one is. One that cannot see (LFM3) has pictures left out, and is told one was left out.
- Ollama gives a model a short memory unless asked for more. Our instructions and tools
  alone are long, so we ask for a longer one (see CONTEXT below).
- Some local models (Qwen 3.5 is one) think in private before they answer, unless told
  not to. We tell them not to: on this laptop, thinking made Qwen 3.5 4B take six and a
  half minutes over one short question. To turn it on anyway, put LOCAL_THINK=on in the
  .env file. A model that cannot think (LFM3) will then refuse to answer.
"""

import json
import os
import uuid
from types import SimpleNamespace

import requests
from dotenv import load_dotenv

from sarvam_model import messages_for_sarvam, tools_for_sarvam

# Where Ollama answers. 'localhost' means this computer itself.
ADDRESS = "http://localhost:11434/api/chat"
DETAILS_ADDRESS = "http://localhost:11434/api/show"
DEFAULT_MODEL = "lfm3"
# How much the model can hold at once, counted in tokens (word-pieces). Change it with a
# line like LOCAL_CONTEXT=65536 in the .env file. More uses more of the laptop's memory.
DEFAULT_CONTEXT = 32768
# A laptop is slow next to a data centre, so one answer may take a while.
SECONDS = 300
NO_PICTURES = "(A picture was here. This model cannot see pictures, so it was left out.)"


def chosen_model():
    """The model named in .env, or LFM3 if none is named."""
    load_dotenv()
    return os.environ.get("LOCAL_MODEL", "").strip() or DEFAULT_MODEL


def chosen_context():
    """How much the model is asked to hold at once: the number in .env, or the default."""
    load_dotenv()
    asked = os.environ.get("LOCAL_CONTEXT", "").strip()
    return int(asked) if asked.isdigit() and int(asked) >= 2048 else DEFAULT_CONTEXT


def thinking_on():
    """Whether the model should think in private before it answers. Off unless .env says LOCAL_THINK=on."""
    load_dotenv()
    return os.environ.get("LOCAL_THINK", "").strip().lower() == "on"


# Filled in as models are asked about: whether each one can see pictures.
SEES = {}


def can_see(model):
    """Whether this model takes pictures. Ollama is asked once per model; no answer means no."""
    if model not in SEES:
        try:
            details = requests.post(DETAILS_ADDRESS, json={"model": model}, timeout=10).json()
            SEES[model] = "vision" in (details.get("capabilities") or [])
        except (requests.RequestException, ValueError):
            return False
    return SEES[model]


def messages_for_ollama(messages, can_search=False, sees=False):
    """Our conversation in Ollama's format. Sarvam's format is nearly the same, so start from that.

    `sees` says whether the model takes pictures. If not, they are left out and it is told so.
    """
    rewritten = []
    # A tool's answer has to name its tool, and only the request before it knows the name.
    names = {}
    for message in messages_for_sarvam(messages, can_search):
        message = dict(message)
        if isinstance(message.get("content"), list):
            # Words and pictures together. Ollama wants the pictures in a field of their own.
            words = [bit.get("text", "") for bit in message["content"] if bit.get("type") == "text"]
            pictures = [bit["image_url"]["url"].split("base64,", 1)[-1]
                        for bit in message["content"] if bit.get("type") == "image_url"]
            if sees and pictures:
                message["images"] = pictures
            elif pictures:
                words.append(NO_PICTURES)
            message["content"] = "\n".join(word for word in words if word)
        if message.get("tool_calls"):
            requests_made = []
            for request in message["tool_calls"]:
                names[request["id"]] = request["function"]["name"]
                # Ollama wants what the tool was given as a thing, not as text.
                requests_made.append({"id": request["id"], "type": "function", "function": {
                    "name": request["function"]["name"],
                    "arguments": json.loads(request["function"]["arguments"]) or {}}})
            message["tool_calls"] = requests_made
        if message["role"] == "tool":
            message["tool_name"] = names.get(message.get("tool_call_id"), "")
        rewritten.append(message)
    return rewritten


def reply_in_house_format(answer):
    """Ollama's reply, rewritten to look like the replies the rest of the program expects."""
    message = answer.get("message") or {}
    pieces = []
    # Only the answer is taken. The working-out arrives beside it, in its own field
    # ('thinking'), and is left behind here so the family never sees it.
    if message.get("content"):
        pieces.append(SimpleNamespace(type="text", text=message["content"]))
    requests_made = message.get("tool_calls") or []
    for request in requests_made:
        function = request.get("function") or {}
        details = function.get("arguments")
        if isinstance(details, str):
            try:
                details = json.loads(details)
            except ValueError:
                details = {}
        if not isinstance(details, dict):
            details = {}  # the tool will complain, and the model gets a chance to try again
        # Ollama does not always number its requests, and ours must each have their own.
        number = request.get("id") or "local_" + uuid.uuid4().hex[:12]
        pieces.append(SimpleNamespace(type="tool_use", id=number, name=function.get("name", ""), input=details))

    if requests_made:
        stop_reason = "tool_use"
    elif answer.get("done_reason") == "length":
        stop_reason = "max_tokens"
    else:
        stop_reason = "end_turn"
    usage = SimpleNamespace(input_tokens=answer.get("prompt_eval_count") or 0,
                            cache_read_input_tokens=0, cache_creation_input_tokens=0)
    return SimpleNamespace(stop_reason=stop_reason, content=pieces, usage=usage)


def send(request):
    """Hand one request to Ollama on this computer and return its answer."""
    try:
        response = requests.post(ADDRESS, json=request, timeout=SECONDS)
    except requests.ConnectionError:
        raise RuntimeError("Ollama is not running on this laptop. Open the Ollama app and try again.")
    except requests.Timeout:
        raise RuntimeError("The local model did not answer within " + str(SECONDS) + " seconds.")
    if response.status_code != 200:
        raise RuntimeError("Ollama would not answer (" + response.text[:200] + "). "
                           "If the model is missing, fetch it with: ollama pull " + request["model"])
    return response.json()


def ask(messages, tools=None):
    """Send the conversation so far to the local model and return its reply in the house format."""
    rewritten_tools = tools_for_sarvam(tools)
    can_search = any(tool["function"]["name"] == "search_web" for tool in rewritten_tools)
    request = {
        "model": chosen_model(),
        "messages": messages_for_ollama(messages, can_search, sees=can_see(chosen_model())),
        "stream": False,
        "think": thinking_on(),
        "options": {"num_ctx": chosen_context()},
    }
    if rewritten_tools:
        request["tools"] = rewritten_tools
    return reply_in_house_format(send(request))
