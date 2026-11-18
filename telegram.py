"""The one place in this project that talks to Telegram.

It can fetch new messages, send a message and send a picture.
A WhatsApp version later would be a second file like this one.
"""

import os
import sys

import requests
from dotenv import load_dotenv


class TelegramError(Exception):
    """Telegram could not be reached. The message never contains the bot token."""


def api_address():
    """Build the web address for our bot. It includes the secret token."""
    load_dotenv()
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    if not token:
        sys.exit("No bot token found. Paste it into the .env file after TELEGRAM_BOT_TOKEN=")
    return "https://api.telegram.org/bot" + token


def call(method, how, **details):
    """Make one request to Telegram and return its answer.

    The web address contains the secret token, and a network error quotes
    that address. So we never pass the original error on: we raise our own,
    naming only the kind of failure. `from None` drops the original entirely.
    """
    try:
        return how(api_address() + "/" + method, **details).json()
    except (requests.RequestException, ValueError) as problem:
        raise TelegramError("could not reach Telegram (" + type(problem).__name__ + ")") from None


def allowed_ids():
    """The Telegram IDs allowed to use the bot, read from .env. Empty means nobody."""
    raw = os.environ.get("TELEGRAM_ALLOWED_IDS", "")
    return [part.strip() for part in raw.split(",") if part.strip()]


def get_me():
    """Ask Telegram about our own bot. Gives back its details, including its username."""
    answer = call("getMe", requests.get, timeout=20)
    if not answer.get("ok"):
        sys.exit("Telegram said no: " + str(answer.get("description")))
    return answer["result"]


def get_updates(offset):
    """Ask Telegram for anything new. Waits up to 30 seconds for something to arrive.

    `offset` is the number of the next event we want, so we never get one twice.
    """
    answer = call("getUpdates", requests.get, params={"offset": offset, "timeout": 30}, timeout=40)
    if not answer.get("ok"):
        sys.exit("Telegram said no: " + str(answer.get("description")))
    return answer["result"]


def send_message(chat_id, text):
    """Send text to a chat. `chat_id` says which conversation to send it to."""
    # No link previews: to draw one, Telegram's own computers open the web address in the
    # message. An address with private words tucked inside would then reach the page's
    # owner without anyone clicking it.
    call("sendMessage", requests.post, timeout=20,
         json={"chat_id": chat_id, "text": text, "link_preview_options": {"is_disabled": True}})


def send_photo(chat_id, path, caption=None):
    """Send a picture file to a chat, with an optional line of text under it."""
    details = {"chat_id": str(chat_id)}
    if caption:
        details["caption"] = caption[:1000]
    with open(path, "rb") as picture:
        answer = call("sendPhoto", requests.post, data=details, files={"photo": picture}, timeout=60)
    if not answer.get("ok"):
        raise TelegramError("Telegram would not take the picture (" + str(answer.get("description"))[:100] + ")")
