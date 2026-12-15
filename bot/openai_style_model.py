"""Three more models: OpenAI, Google Gemini and OpenRouter. This file is a translator, like sarvam_model.py.

All three take the same kind of request, the style OpenAI made popular ("chat completions").
Sarvam speaks it too, so this file borrows Sarvam's rewriting and only changes where the
request goes and which key it carries:

  openai       https://api.openai.com/v1                          key: OPENAI_API_KEY
  google       https://generativelanguage.googleapis.com/v1beta/openai   key: GEMINI_API_KEY
  openrouter   https://openrouter.ai/api/v1                       key: OPENROUTER_API_KEY

OpenRouter is one key for hundreds of models from many makers (Claude, GPT, Gemini, Llama...):
the model name says which, like anthropic/claude-haiku-5.5.

To use one, pick it in the app (AI model), or put MODEL_PROVIDER=openai (or google, or
openrouter) and the key in the .env file. To pick another model, put a line like
OPENAI_MODEL=gpt-6.2-sol (or GEMINI_MODEL=..., OPENROUTER_MODEL=...) in the .env file.
How hard the model thinks before answering is picked in the app (AI_EFFORT=low, medium or high).

Web search: like Sarvam, these get our search_web tool (see websearch.py).
"""

import json
import os
from types import SimpleNamespace

import requests
from dotenv import load_dotenv

from sarvam_model import messages_for_sarvam, tools_for_sarvam

# For each service: where it answers, which setting holds the key, which holds the model
# name, the model used when none is named, and the service's name for messages.
SERVICES = {
    "openai": {
        "address": "https://api.openai.com/v1/chat/completions",
        "key": "OPENAI_API_KEY", "model": "OPENAI_MODEL", "default": "gpt-6-luna", "name": "OpenAI",
    },
    "google": {
        "address": "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        "key": "GEMINI_API_KEY", "model": "GEMINI_MODEL", "default": "gemini-3.8-flash", "name": "Google Gemini",
    },
    "openrouter": {
        "address": "https://openrouter.ai/api/v1/chat/completions",
        "key": "OPENROUTER_API_KEY", "model": "OPENROUTER_MODEL", "default": "anthropic/claude-haiku-5.5",
        "name": "OpenRouter",
    },
}

# A big model can take a while over a long answer.
SECONDS = 180


def chosen_model(service):
    """The model named in .env (or in the app), or the service's default."""
    load_dotenv()
    where = SERVICES[service]
    return os.environ.get(where["model"], "").strip() or where["default"]


def chosen_effort():
    """How hard the model should think, as picked in the app: low, medium or high. Empty means its default."""
    load_dotenv()
    effort = os.environ.get("AI_EFFORT", "").strip().lower()
    return effort if effort in ("low", "medium", "high") else ""


def reply_in_house_format(answer):
    """The service's reply, rewritten to look like the replies the rest of the program expects."""
    choice = (answer.get("choices") or [{}])[0]
    message = choice.get("message") or {}
    pieces = []
    # Only the answer is taken. Any working-out comes in its own field and is left behind.
    if message.get("content"):
        pieces.append(SimpleNamespace(type="text", text=message["content"]))
    requests_made = message.get("tool_calls") or []
    for request in requests_made:
        function = request.get("function") or {}
        try:
            details = json.loads(function.get("arguments") or "{}")
        except (TypeError, ValueError):
            details = {}  # the tool will complain, and the model gets a chance to try again
        if not isinstance(details, dict):
            details = {}
        piece = SimpleNamespace(type="tool_use", id=request.get("id"), name=function.get("name", ""), input=details)
        # Gemini hands back a sealed note with each tool request ("thought signature") and
        # refuses the next request unless the note comes back with it. Keep it to send back.
        if request.get("extra_content"):
            piece.extra_content = request["extra_content"]
        pieces.append(piece)

    if requests_made:
        stop_reason = "tool_use"
    elif choice.get("finish_reason") == "length":
        stop_reason = "max_tokens"
    else:
        stop_reason = "end_turn"

    # Sizes, under the same names Claude uses, so the timer reads them all the same way.
    usage = answer.get("usage") or {}
    sent = usage.get("prompt_tokens") or 0
    cached = (usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0
    return SimpleNamespace(stop_reason=stop_reason, content=pieces, usage=SimpleNamespace(
        input_tokens=sent - cached, cache_read_input_tokens=cached, cache_creation_input_tokens=0))


def send(service, request):
    """Hand one request to the service and return its answer."""
    load_dotenv()
    where = SERVICES[service]
    key = os.environ.get(where["key"], "").strip()
    if not key:
        raise RuntimeError("No " + where["name"] + " key found. Paste it in the app (AI model), "
                           "or into the .env file after " + where["key"] + "=")
    headers = {"Authorization": "Bearer " + key, "Content-Type": "application/json"}
    if service == "openrouter":
        # Optional: lets OpenRouter show which app the messages came from.
        headers["X-Title"] = "Family Buddy"
    try:
        response = requests.post(where["address"], json=request, headers=headers, timeout=SECONDS)
    except requests.Timeout:
        raise RuntimeError(where["name"] + " did not answer within " + str(SECONDS) + " seconds.")
    except requests.RequestException:
        raise RuntimeError(where["name"] + " could not be reached. Check the internet connection.")
    if response.status_code != 200:
        # The service's own words say what went wrong (a wrong key, an unknown model...).
        problem = RuntimeError(where["name"] + " would not answer (" + str(response.status_code) + ": "
                               + response.text[:300] + ")")
        problem.status_code = response.status_code  # lets model.key_refused spot a bad key
        raise problem
    return response.json()


def ask(service, messages, tools=None):
    """Send the conversation so far to one of the services and return its reply in the house format."""
    if service not in SERVICES:
        raise RuntimeError("Unknown service: " + service)
    rewritten_tools = tools_for_sarvam(tools)
    can_search = any(tool["function"]["name"] == "search_web" for tool in rewritten_tools)
    request = {"model": chosen_model(service), "messages": messages_for_sarvam(messages, can_search)}
    if rewritten_tools:
        request["tools"] = rewritten_tools
    effort = chosen_effort()
    if effort:
        # OpenAI and Gemini take the level as it is. OpenRouter passes it on to whichever
        # model it reaches, in a field of its own.
        if service == "openrouter":
            request["reasoning"] = {"effort": effort}
        else:
            request["reasoning_effort"] = effort
    return reply_in_house_format(send(service, request))
