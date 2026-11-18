"""The gateway: connects Telegram to the agent loop.

For every message that arrives it decides whether to answer, hands the
text to the same reply() the terminal chat uses, and sends the answer back.

Run it with:  .venv/bin/python gateway.py     (stop with Ctrl+C)
"""

import os
import re
import time

from dotenv import load_dotenv

import chatlog
import compaction
from agent import reply
from model import ask_model
from reminders import send_due_reminders, send_summary_if_due
from review import check_in_if_due
from routines import run_due
from telegram import TelegramError, allowed_ids, get_me, get_updates, send_message

# One conversation per chat, kept in memory while the program runs.
# After a restart this is empty, and each chat is refilled from the chat log
# the first time that chat speaks again.
conversations = {}


def addressed_to_bot(message, bot_username):
    """In a group: was this message meant for the bot?

    Yes if it mentions the bot by @name, or is a reply to something the bot said.
    """
    if not bot_username:
        return False
    if "@" + bot_username.lower() in message["text"].lower():
        return True
    replied_to = message.get("reply_to_message", {}).get("from", {}).get("username", "")
    return replied_to.lower() == bot_username.lower()


def handle_message(message, ask=ask_model, bot_username=None):
    """Decide what to say back to one incoming message. None means stay silent."""
    if "text" not in message:
        return None  # photos, stickers and voice notes come in a later slice

    sender = message["from"]
    chat = message["chat"]
    name = sender.get("first_name", "Someone")
    text = message["text"]

    # Only answer people on the allowed list. Strangers get silence,
    # and the model is never called for them, so they cost nothing.
    if str(sender["id"]) not in allowed_ids():
        print("Ignored", name, "(ID " + str(sender["id"]) + "). "
              "To allow them, add that ID to TELEGRAM_ALLOWED_IDS in .env and restart.")
        return None

    # In a group, stay quiet unless spoken to. Otherwise every bit of family
    # chatter would be sent to the model.
    if chat["type"] != "private":
        if not addressed_to_bot(message, bot_username):
            return None
        # Take the @name out, so the model just sees the request.
        text = re.sub("@" + re.escape(bot_username), "", text, flags=re.IGNORECASE).strip()

    # Telegram sends "/start" when someone first opens the bot.
    if text.strip().startswith("/start"):
        return "Hi " + name + "! I keep the family's lists. Tell me what to remember, or ask what's on a list."

    # Add the message to this chat's conversation, with the speaker's name,
    # then run the agent loop exactly as the terminal chat does.
    if chat["id"] not in conversations:
        # First message from this chat since the program started: pick up where it left off.
        conversations[chat["id"]] = chatlog.history(chat["id"])
    messages = conversations[chat["id"]]
    said = name + ": " + text
    messages.append({"role": "user", "content": said})
    stats = {}
    started = time.time()
    answer = reply(messages, ask=ask, context={"chat_id": chat["id"], "sender": name}, stats=stats)
    print("Replied in {:.1f}s: {} round trip(s) to the model, {:,} tokens sent on the last one, {:,} of them from the cache.".format(
        time.time() - started, stats["rounds"], stats["sent"], stats["from_cache"]))
    # Write the exchange down, so it is still there after a restart.
    if answer:
        chatlog.record(chat["id"], said, answer)
        tidy_up(chat["id"], messages, stats["sent"], ask)
    return answer


def tidy_up(chat_id, messages, sent, ask):
    """If the chat has grown long, swap its old part for a summary.

    The live chat is then rebuilt from the chat log: the summary plus the
    recent lines, words only. Tool calls and the model's working-out are dropped.
    """
    if not compaction.is_due(chat_id, sent):
        return
    try:
        if compaction.compact(chat_id, ask):
            print("Chat was getting long, so the old part is now a summary.")
    except Exception as problem:
        # The family already has their answer. A failed summary can wait for next time.
        print("Could not summarise the chat this time:", type(problem).__name__)
        return
    messages[:] = chatlog.history(chat_id)


def main():
    load_dotenv()
    print("Gateway running. Message your bot in Telegram. Press Ctrl+C to stop.")
    if not allowed_ids():
        print("Nobody is on the allowed list yet, so the bot will stay silent.")

    # Ask Telegram what our bot is called, so we can spot mentions in groups.
    bot_username = get_me()["username"]
    print("Bot name: @" + bot_username)

    next_update = 0
    try:
        while True:
            try:
                # Is it time for the morning summary? Checked every time round,
                # which is at least every 30 seconds.
                if send_summary_if_due():
                    print("Sent the morning summary.")
                # Any timed reminders whose moment has arrived?
                sent = send_due_reminders()
                if sent:
                    print("Sent", sent, "reminder(s).")
                # Is it time for the agent to look things over by itself?
                if check_in_if_due():
                    print("The agent checked in and had something to say.")

                # Any routines whose time has come? The model is woken for each one.
                for told in run_due():
                    print("A routine ran and had something to say.")
                    # Written down like any exchange, so a follow-up question makes sense.
                    chatlog.record(told["chat_id"], told["said"], told["answer"])
                    if told["chat_id"] in conversations:
                        conversations[told["chat_id"]] += [
                            {"role": "user", "content": told["said"]},
                            {"role": "assistant", "content": told["answer"]},
                        ]

                updates = get_updates(next_update)
            except TelegramError as problem:
                # The internet dropped for a moment. Wait and try again.
                print("Retrying in 5 seconds:", problem)
                time.sleep(5)
                continue
            except Exception as problem:
                # Anything else going wrong in the scheduled jobs must not stop the bot.
                print("A scheduled job failed:", type(problem).__name__)
                time.sleep(5)
                continue

            for update in updates:
                next_update = update["update_id"] + 1
                message = update.get("message")
                if not message:
                    continue
                try:
                    answer = handle_message(message, bot_username=bot_username)
                except Exception as problem:
                    print("Something went wrong:", type(problem).__name__, problem)
                    answer = "Something went wrong on my side. Please try again."
                if answer:
                    try:
                        send_message(message["chat"]["id"], answer)
                    except TelegramError as problem:
                        print("Could not send the reply:", problem)
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
