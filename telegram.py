"""The one place in this project that talks to Telegram.

It can do two things: fetch new messages, and send a message.
A WhatsApp version later would be a second file like this one.
"""

import os
import sys

import requests
from dotenv import load_dotenv


def api_address():
    """Build the web address for our bot. It includes the secret token."""
    load_dotenv()
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    if not token:
        sys.exit("No bot token found. Paste it into the .env file after TELEGRAM_BOT_TOKEN=")
    return "https://api.telegram.org/bot" + token


def allowed_ids():
    """The Telegram IDs allowed to use the bot, read from .env. Empty means nobody."""
    raw = os.environ.get("TELEGRAM_ALLOWED_IDS", "")
    return [part.strip() for part in raw.split(",") if part.strip()]


def get_me():
    """Ask Telegram about our own bot. Gives back its details, including its username."""
    answer = requests.get(api_address() + "/getMe", timeout=20).json()
    if not answer.get("ok"):
        sys.exit("Telegram said no: " + str(answer.get("description")))
    return answer["result"]


def get_updates(offset):
    """Ask Telegram for anything new. Waits up to 30 seconds for something to arrive.

    `offset` is the number of the next event we want, so we never get one twice.
    """
    answer = requests.get(
        api_address() + "/getUpdates",
        params={"offset": offset, "timeout": 30},
        timeout=40,
    ).json()
    if not answer.get("ok"):
        sys.exit("Telegram said no: " + str(answer.get("description")))
    return answer["result"]


def send_message(chat_id, text):
    """Send text to a chat. `chat_id` says which conversation to send it to."""
    requests.post(
        api_address() + "/sendMessage",
        json={"chat_id": chat_id, "text": text},
        timeout=20,
    )
