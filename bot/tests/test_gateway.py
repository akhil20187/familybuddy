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


# ---- A kid on the family iPad gets only kid-safe tools, enforced in code ----

def test_a_kid_is_offered_only_kid_safe_tools(tmp_list):
    gateway.conversations.clear()
    seen = []

    def ask(messages, tools=None):
        seen.append({t["name"] for t in tools or []})
        return text("Hi Aarav.")

    gateway.answer_text("app:kid:p1", "Aarav", "kid:p1", "hello", ask=ask, kid=True)
    offered = seen[0]
    assert {"show_list", "add_items", "show_timetable", "find_events", "set_reminder"} <= offered
    for grown_up_only in ("remember", "forget", "remove_items", "tick_items", "remove_event", "change_event",
                          "show_lists", "search_web", "browser", "routine", "gmail__read_mail", "instamart__update_cart"):
        assert grown_up_only not in offered


def test_a_grown_up_still_gets_every_tool(tmp_list):
    gateway.conversations.clear()
    seen = []

    def ask(messages, tools=None):
        seen.append({t["name"] for t in tools or []})
        return text("Hi.")

    gateway.answer_text("app:u1", "Asha", "u1", "hello", ask=ask)
    assert {"remember", "remove_items", "show_lists"} <= seen[0]


def test_kid_tools_refuse_any_list_but_groceries_and_any_grown_up_tool(tmp_list):
    import lists
    import tools
    lists.add_items("bills", ["electricity"], by="Asha")
    kid = {"kid": True, "sender": "Aarav", "chat_id": "app:kid:p1"}
    assert "electricity" not in tools.run_tool("show_list", {"list": "bills"}, kid)
    assert "only" in tools.run_tool("add_items", {"list": "bills", "items": ["toy"]}, kid).lower()
    assert "toy" not in str(lists.load() if hasattr(lists, "load") else "")
    assert "grown-up" in tools.run_tool("remember", {"fact": "x"}, kid).lower()
    tools.run_tool("add_items", {"list": "Groceries", "items": ["cornflakes"]}, kid)
    assert "cornflakes" in tools.run_tool("show_list", {"list": "groceries"}, kid)


def test_a_kid_only_sees_and_cancels_their_own_reminders(tmp_list):
    import reminders
    import tools
    reminders.set_reminder("pay the electricity bill", "2099-01-01 18:00", chat_id="app:u1", by="Asha")
    kid = {"kid": True, "sender": "Aarav", "chat_id": "app:kid:p1"}
    tools.run_tool("set_reminder", {"text": "pack PE kit", "when": "2099-01-01 07:00"}, kid)
    shown = tools.run_tool("show_reminders", {}, kid)
    assert "pack PE kit" in shown and "electricity" not in shown
    grown_ups = next(r for r in reminders.load_reminders() if "electricity" in r["text"])
    tools.run_tool("cancel_reminder", {"number": grown_ups["id"]}, kid)
    assert any("electricity" in r["text"] for r in reminders.load_reminders())


def test_only_grown_ups_can_remind_everyone(tmp_list):
    import reminders
    import tools
    tools.run_tool("set_reminder", {"text": "pack PE kit", "when": "2099-01-01 07:00", "for_everyone": True},
                   {"kid": True, "sender": "Aarav", "chat_id": "app:kid:p1"})
    tools.run_tool("set_reminder", {"text": "pay the bill", "when": "2099-01-01 07:00", "for_everyone": True},
                   {"sender": "Asha", "chat_id": "app:u1"})
    saved = {r["text"]: r.get("everyone", False) for r in reminders.load_reminders()}
    assert saved == {"pack PE kit": False, "pay the bill": True}


def test_a_kid_finds_every_family_event_except_ones_kept_from_the_kids(tmp_list):
    import family_calendar
    import tools
    family_calendar.add_event({"title": "Sports day", "date": "2026-11-28", "who": ["Aarav"]})
    family_calendar.add_event({"title": "Diwali party", "date": "2026-11-28"})
    family_calendar.add_event({"title": "Wedding to attend", "date": "2026-11-28", "who": ["Asha"]})
    family_calendar.add_event({"title": "Birthday surprise", "date": "2026-11-28", "private": True})
    kid = {"kid": True, "sender": "Aarav", "chat_id": "app:kid:p1"}
    found = tools.run_tool("find_events", {"from": "2026-11-01", "to": "2026-11-30"}, kid)
    assert "Sports day" in found and "Diwali party" in found and "Wedding" in found
    assert "surprise" not in found
    grown_up = tools.run_tool("find_events", {"from": "2026-11-01", "to": "2026-11-30"}, {"sender": "Asha"})
    assert "surprise" in grown_up


def test_a_kid_is_never_shown_the_family_notes(tmp_list, monkeypatch):
    import memory
    monkeypatch.setattr(memory, "as_text", lambda: "- Papa's bank PIN hint: birthday.")
    gateway.conversations.clear()
    seen = []

    def ask(messages, tools=None):
        seen.append(str(messages))
        return text("Hi.")

    gateway.answer_text("app:kid:p1", "Aarav", "kid:p1", "what do you remember?", ask=ask, kid=True)
    assert "bank PIN" not in seen[0]
    gateway.answer_text("app:u1", "Asha", "u1", "hello", ask=ask)
    assert "bank PIN" in seen[1]


def test_a_failed_message_is_taken_back_out_so_the_chat_keeps_working(tmp_list):
    """A refused key used to leave the message in the chat with no reply after it, and every
    later message in that chat was then refused by the AI service. Only a new chat worked."""
    import pytest

    gateway.conversations.clear()
    gateway.answer_text("app:u1", "Asha", "u1", "first", ask=scripted([text("Hi.")]))
    before = list(gateway.conversations["app:u1"])

    def refuses(messages, tools=None):
        raise RuntimeError("key refused")

    with pytest.raises(RuntimeError):
        gateway.answer_text("app:u1", "Asha", "u1", "lost", ask=refuses)
    assert gateway.conversations["app:u1"] == before

    seen = []

    def remembers(messages, tools=None):
        seen.append([dict(m) if isinstance(m, dict) else m for m in messages])
        return text("Back again.")

    assert gateway.answer_text("app:u1", "Asha", "u1", "again", ask=remembers) == "Back again."
    users = [m["content"] for m in seen[0] if m.get("role") == "user"]
    assert users == ["Asha: first", "Asha: again"]
