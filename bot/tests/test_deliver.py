"""Automatic checks for deliver.py: messages for app chats wait in an outbox, the rest go to Telegram."""

import pytest

import approvals
import deliver
import telegram
import tools


@pytest.fixture
def no_telegram(monkeypatch):
    """Record every Telegram call instead of making it."""
    calls = []
    for name in ("send_message", "send_buttons", "send_photo", "edit_message"):
        monkeypatch.setattr(telegram, name, lambda *args, _n=name, **kw: calls.append((_n, args)) or 1)
    return calls


def test_app_chat_goes_to_outbox(tmp_list, no_telegram):
    deliver.send_message("app:u1", "hi")
    items = deliver.outbox_since(0)
    assert [(i["chat_id"], i["text"]) for i in items] == [("app:u1", "hi")]
    assert no_telegram == []


def test_telegram_chat_goes_to_telegram(tmp_list, no_telegram):
    deliver.send_message(12345, "hi")
    assert no_telegram == [("send_message", (12345, "hi"))]
    assert deliver.outbox_since(0) == []


def test_outbox_since_skips_older(tmp_list, no_telegram):
    deliver.send_message("app:u1", "first")
    deliver.send_message("app:u2", "second")
    first, second = deliver.outbox_since(0)
    assert second["id"] > first["id"]
    assert [i["text"] for i in deliver.outbox_since(first["id"])] == ["second"]


def test_is_app_chat():
    assert deliver.is_app_chat("app:abc")
    assert not deliver.is_app_chat(12345)
    assert not deliver.is_app_chat("12345")


def test_approval_in_app_chat_is_asked_in_the_app_not_telegram(tmp_list, no_telegram, tmp_path, monkeypatch):
    monkeypatch.setattr(approvals, "FILE", str(tmp_path / "approvals.json"))
    context = {"chat_id": "app:u1", "sender": "Asha", "sender_id": "u1"}
    assert approvals.ask(context, "practice__pretend_order", {}) == approvals.NOT_DONE
    assert no_telegram == []
    [question] = [i for i in deliver.outbox_since(0) if i.get("ask")]
    assert question["chat_id"] == "app:u1" and question["choices"] == ["yes", "no"]


def test_phone_picture_in_app_chat_is_refused(tmp_list, no_telegram, monkeypatch):
    import phone
    monkeypatch.setattr(phone, "take_screenshot", lambda path: open(path, "wb").close())
    with pytest.raises(ValueError, match="can't be sent to the app yet"):
        tools.send_phone_screenshot({"chat_id": "app:u1"})
    assert no_telegram == []
