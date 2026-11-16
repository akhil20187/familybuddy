"""Automatic checks for the chat log: what lets a chat survive a restart."""

import json
import sqlite3

import chatlog
import gateway
from tests.test_agent import scripted, text, tool_calls
from tests.test_gateway import telegram_message


def restart():
    """Pretend the program was stopped and started: everything in memory is gone."""
    gateway.conversations.clear()


def watching(replies):
    """A pretend model that also keeps a copy of what it was shown each time."""
    seen = []
    replies = list(replies)

    def ask(messages, tools=None):
        seen.append([dict(m) if isinstance(m, dict) else m for m in messages])
        return replies.pop(0)

    return ask, seen


def test_what_was_said_is_written_to_the_log(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    restart()
    gateway.handle_message(telegram_message(111, "hello"), ask=scripted([text("Hi Asha.")]))
    saved = chatlog.read_all()["111"]
    assert [(line["who"], line["text"]) for line in saved] == [("user", "Asha: hello"), ("bot", "Hi Asha.")]
    assert saved[0]["at"]  # each line notes when it was said


def test_after_a_restart_the_model_still_sees_the_earlier_chat(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    restart()
    gateway.handle_message(telegram_message(111, "my name is Asha"), ask=scripted([text("Nice to meet you.")]))
    restart()
    ask, seen = watching([text("You are Asha.")])
    gateway.handle_message(telegram_message(111, "who am I?"), ask=ask)

    shown = seen[0]
    assert shown[0] == {"role": "user", "content": "Asha: my name is Asha"}
    assert shown[1] == {"role": "assistant", "content": "Nice to meet you."}
    assert shown[2] == {"role": "user", "content": "Asha: who am I?"}


def test_only_the_words_are_saved_not_tool_calls(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    restart()
    fake = scripted([tool_calls(("add_items", {"list": "groceries", "items": [{"name": "milk"}]})), text("Added milk.")])
    gateway.handle_message(telegram_message(111, "we need milk"), ask=fake)
    assert [line["text"] for line in chatlog.read_all()["111"]] == ["Asha: we need milk", "Added milk."]
    assert "add_items" not in str(chatlog.read_all())


def test_each_chat_gets_back_only_its_own_history(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111,222")
    restart()
    gateway.handle_message(telegram_message(111, "hello"), ask=scripted([text("Hi Asha.")]))
    gateway.handle_message(telegram_message(222, "hey", name="Ravi"), ask=scripted([text("Hi Ravi.")]))
    restart()
    assert chatlog.history(111) == [
        {"role": "user", "content": "Asha: hello"},
        {"role": "assistant", "content": "Hi Asha."},
    ]
    assert chatlog.history(222)[0]["content"] == "Ravi: hey"


def test_only_the_recent_part_is_handed_back_and_it_starts_with_the_person(tmp_list):
    for number in range(30):
        chatlog.record(111, "question " + str(number), "answer " + str(number))
    recent = chatlog.history(111, last=5)
    # Asked for 5 lines, but the oldest would be a bot line, so it is dropped.
    assert [m["content"] for m in recent] == ["question 28", "answer 28", "question 29", "answer 29"]
    assert recent[0]["role"] == "user"
    # The file itself still has everything.
    assert len(chatlog.read_all()["111"]) == 60


def test_a_failed_reply_leaves_no_half_finished_exchange(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    restart()

    def broken(messages, tools=None):
        raise RuntimeError("the model is unreachable")

    try:
        gateway.handle_message(telegram_message(111, "hello"), ask=broken)
    except RuntimeError:
        pass
    assert chatlog.read_all() == {}


# --- the database ---

def test_the_chats_are_kept_in_a_database(tmp_list):
    chatlog.record(111, "hello", "Hi.")
    db = sqlite3.connect(chatlog.CHATS_DB)
    assert db.execute("SELECT chat, who, text FROM lines ORDER BY id").fetchall() == [
        ("111", "user", "hello"), ("111", "bot", "Hi."),
    ]
    db.close()


def test_a_damaged_database_is_set_aside_never_overwritten(tmp_list, tmp_path):
    open(chatlog.CHATS_DB, "w").write("this is not a database")
    # The bot carries on with a fresh start instead of crashing...
    assert chatlog.history(111) == []
    chatlog.record(111, "hello", "Hi.")
    assert chatlog.read_all()["111"][0]["text"] == "hello"
    # ...and the unreadable file is still there under another name, untouched.
    kept = [path for path in tmp_path.iterdir() if "damaged" in path.name]
    assert len(kept) == 1
    assert kept[0].read_text() == "this is not a database"


def test_the_old_json_log_is_brought_across_once(tmp_list):
    old = {"111": [
        {"who": "user", "text": "Asha: feeling tired", "at": "2026-11-15T02:07:00"},
        {"who": "bot", "text": "Get some rest.", "at": "2026-11-15T02:07:05"},
        {"who": "summary", "text": "Asha was tired.", "at": "2026-11-15T15:57:00"},
        {"who": "user", "text": "Asha: add milk", "at": "2026-11-16T09:00:00"},
        {"who": "bot", "text": "Added milk.", "at": "2026-11-16T09:00:04"},
    ]}
    json.dump(old, open(chatlog.OLD_CHATS_FILE, "w"))

    # Every line arrives, in the same order, with the time it was said.
    assert chatlog.read_all() == old
    # The summary still stands in for the lines before it.
    assert "Asha was tired." in chatlog.history(111)[0]["content"]
    assert [m["content"] for m in chatlog.history(111)[1:]] == ["Asha: add milk", "Added milk."]

    # New lines go to the database. The old file is left exactly as it was, and is not read again.
    chatlog.record(111, "thanks", "Welcome.")
    assert json.load(open(chatlog.OLD_CHATS_FILE)) == old
    assert len(chatlog.read_all()["111"]) == 7


def test_an_unreadable_old_file_is_left_alone(tmp_list):
    open(chatlog.OLD_CHATS_FILE, "w").write("{ this is not valid")
    assert chatlog.history(111) == []
    chatlog.record(111, "hello", "Hi.")
    assert open(chatlog.OLD_CHATS_FILE).read() == "{ this is not valid"
    assert chatlog.read_all()["111"][0]["text"] == "hello"
