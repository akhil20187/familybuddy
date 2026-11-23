"""Slice 2, lesson 3: an echo bot. It repeats back whatever you send.

No AI here. This lesson is only about the round trip:
phone -> Telegram -> laptop -> Telegram -> phone.
Stop it with Ctrl+C.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from telegram import get_updates, send_message

next_update = 0
print("Echo bot running. Message your bot in Telegram. Press Ctrl+C to stop.")

try:
    while True:
        for update in get_updates(next_update):
            next_update = update["update_id"] + 1

            message = update.get("message")
            if not message or "text" not in message:
                continue

            chat_id = message["chat"]["id"]
            print("Got:", message["text"])
            send_message(chat_id, "You said: " + message["text"])
except KeyboardInterrupt:
    print("\nStopped.")
