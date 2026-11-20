"""The one place in this project that talks to Telegram.

It can fetch new messages and button presses, fetch a file someone sent, send a message
(with or without buttons), rewrite one, and send a picture.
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


def send_buttons(chat_id, text, buttons):
    """Send text with a row of buttons under it. Gives back the message's number.

    `buttons` is a list of (label, data) pairs. When one is pressed, Telegram sends us
    its data, which is how we know which question was answered and how.
    """
    row = [{"text": label, "callback_data": data} for label, data in buttons]
    answer = call("sendMessage", requests.post, timeout=20,
                  json={"chat_id": chat_id, "text": text, "link_preview_options": {"is_disabled": True},
                        "reply_markup": {"inline_keyboard": [row]}})
    if not answer.get("ok"):
        raise TelegramError("Telegram would not send the question")
    return answer["result"]["message_id"]


def answer_press(press_id, text=""):
    """Tell Telegram a button press was received, which stops the spinner on the button.

    `text`, if given, pops up briefly for the person who pressed, and nobody else.
    """
    call("answerCallbackQuery", requests.post, timeout=20, json={"callback_query_id": press_id, "text": text})


def edit_message(chat_id, message_id, text):
    """Rewrite a message we sent earlier. Its buttons, if it had any, are taken away."""
    call("editMessageText", requests.post, timeout=20,
         json={"chat_id": chat_id, "message_id": message_id, "text": text,
               "link_preview_options": {"is_disabled": True}})


def download(file_id, most_bytes):
    """Fetch a file someone sent to the bot. Gives back its bytes.

    Two steps: ask Telegram where the file is, then fetch it from there. Anything
    bigger than `most_bytes` is refused, and no more than that is ever read.
    """
    answer = call("getFile", requests.get, params={"file_id": file_id}, timeout=20)
    if not answer.get("ok"):
        raise TelegramError("Telegram would not hand over the file (" + str(answer.get("description"))[:100] + ")")
    where = answer["result"]
    if where.get("file_size", 0) > most_bytes:
        raise TelegramError("the file is bigger than allowed")
    # This address also contains the secret token, so the same care is taken as in call().
    address = api_address().replace("/bot", "/file/bot", 1) + "/" + where["file_path"]
    try:
        fetched = requests.get(address, timeout=60, stream=True)
        if fetched.status_code != 200:
            raise TelegramError("Telegram would not hand over the file (" + str(fetched.status_code) + ")")
        data = b""
        for chunk in fetched.iter_content(65536):
            data += chunk
            if len(data) > most_bytes:
                raise TelegramError("the file is bigger than allowed")
    except requests.RequestException as problem:
        raise TelegramError("could not fetch the file (" + type(problem).__name__ + ")") from None
    return data


def send_photo(chat_id, path, caption=None):
    """Send a picture file to a chat, with an optional line of text under it."""
    details = {"chat_id": str(chat_id)}
    if caption:
        details["caption"] = caption[:1000]
    with open(path, "rb") as picture:
        answer = call("sendPhoto", requests.post, data=details, files={"photo": picture}, timeout=60)
    if not answer.get("ok"):
        raise TelegramError("Telegram would not take the picture (" + str(answer.get("description"))[:100] + ")")
