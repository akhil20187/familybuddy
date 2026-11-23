"""Automatic checks for the gateway. They use a pretend model and never contact Telegram."""

import gateway
from tests.test_agent import scripted, text


def telegram_message(sender_id, words, chat_id=None, chat_type="private", name="Asha"):
    """A pretend incoming Telegram message."""
    return {
        "from": {"id": sender_id, "first_name": name},
        "chat": {"id": chat_id or sender_id, "type": chat_type},
        "text": words,
    }


def test_allowed_person_gets_a_reply(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111, 222")
    gateway.conversations.clear()
    answer = gateway.handle_message(telegram_message(111, "hello"), ask=scripted([text("Hi Asha.")]))
    assert answer == "Hi Asha."


def test_stranger_gets_silence_and_model_is_never_called(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    gateway.conversations.clear()
    never = scripted([])  # would crash if the model were asked
    assert gateway.handle_message(telegram_message(999, "hello"), ask=never) is None


def test_empty_allowed_list_means_nobody(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "")
    gateway.conversations.clear()
    assert gateway.handle_message(telegram_message(111, "hello"), ask=scripted([])) is None


def test_each_chat_has_its_own_conversation(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111,222")
    gateway.conversations.clear()
    gateway.handle_message(telegram_message(111, "hello"), ask=scripted([text("Hi.")]))
    gateway.handle_message(telegram_message(222, "hey", name="Ravi"), ask=scripted([text("Hi.")]))
    assert gateway.conversations[111][0]["content"] == "Asha: hello"
    assert gateway.conversations[222][0]["content"] == "Ravi: hey"


def test_group_chatter_without_a_mention_is_ignored(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    gateway.conversations.clear()
    in_group = telegram_message(111, "hello everyone", chat_id=-500, chat_type="group")
    assert gateway.handle_message(in_group, ask=scripted([]), bot_username="grocery_bot") is None


def test_group_message_that_mentions_the_bot_is_answered(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    gateway.conversations.clear()
    in_group = telegram_message(111, "@Grocery_Bot we need rice", chat_id=-500, chat_type="group")
    answer = gateway.handle_message(in_group, ask=scripted([text("Added rice.")]), bot_username="grocery_bot")
    assert answer == "Added rice."
    # The mention itself is removed before the model sees the message.
    assert gateway.conversations[-500][0]["content"] == "Asha: we need rice"


def test_replying_to_the_bot_in_a_group_is_answered(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    gateway.conversations.clear()
    in_group = telegram_message(111, "yes please", chat_id=-500, chat_type="supergroup")
    in_group["reply_to_message"] = {"from": {"username": "grocery_bot"}}
    answer = gateway.handle_message(in_group, ask=scripted([text("Done.")]), bot_username="grocery_bot")
    assert answer == "Done."


def test_stranger_mentioning_the_bot_in_a_group_gets_silence(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    gateway.conversations.clear()
    in_group = telegram_message(999, "@grocery_bot add caviar", chat_id=-500, chat_type="group")
    assert gateway.handle_message(in_group, ask=scripted([]), bot_username="grocery_bot") is None


def test_a_network_failure_never_shows_the_bot_token(monkeypatch):
    # The web address we call contains the secret token, and network errors
    # quote that address. The error we pass on must not.
    import requests
    import telegram

    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123456:SECRET-TOKEN")

    def broken(url, **kwargs):
        raise requests.ConnectionError("Max retries exceeded with url: " + url)

    monkeypatch.setattr(requests, "get", broken)
    monkeypatch.setattr(requests, "post", broken)
    for attempt in (lambda: telegram.get_updates(0), lambda: telegram.send_message(1, "hi"), telegram.get_me):
        try:
            attempt()
            assert False, "expected a TelegramError"
        except telegram.TelegramError as problem:
            assert "SECRET-TOKEN" not in str(problem)
            assert problem.__cause__ is None and problem.__suppress_context__
