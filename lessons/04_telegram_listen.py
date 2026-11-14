"""Slice 2, lesson 2: print every message sent to your Telegram bot.

Nothing replies yet. We only watch messages arrive.
Stop it with Ctrl+C.
"""

import os
import sys

import requests
from dotenv import load_dotenv

load_dotenv()
token = os.environ.get("TELEGRAM_BOT_TOKEN")
if not token:
    sys.exit("No bot token found. Paste it into the .env file after TELEGRAM_BOT_TOKEN=")

# Every request to Telegram starts with this address, which includes the token.
API = "https://api.telegram.org/bot" + token

# Telegram numbers every incoming event. We remember where we got to,
# so we are never handed the same message twice.
next_update = 0

print("Listening. Send your bot a message in Telegram. Press Ctrl+C to stop.")

try:
    while True:
        # Ask: "anything new for my bot?" Telegram waits up to 30 seconds
        # for something to arrive before answering. This is long polling.
        answer = requests.get(
            API + "/getUpdates",
            params={"offset": next_update, "timeout": 30},
            timeout=40,
        ).json()

        if not answer.get("ok"):
            sys.exit("Telegram said no: " + str(answer.get("description")))

        for update in answer["result"]:
            next_update = update["update_id"] + 1

            message = update.get("message")
            if not message or "text" not in message:
                continue  # skip stickers, photos, edits and so on for now

            print()
            print("From:     ", message["from"].get("first_name"), "(ID", str(message["from"]["id"]) + ")")
            print("Chat:     ", message["chat"]["type"], "(chat ID", str(message["chat"]["id"]) + ")")
            print("They said:", message["text"])
except KeyboardInterrupt:
    print("\nStopped.")
