"""Automatic checks for the bot's private door, which only the app's server talks to."""

import json
import threading
import urllib.error
import urllib.request

import pytest

import chatlog
import deliver
import gateway
import web_door
from tests.test_agent import text

SECRET = "test-secret"


def always(words):
    """A pretend model that can be asked any number of times and always says the same thing."""
    def ask(messages, tools=None):
        return text(words)
    return ask


@pytest.fixture
def door(tmp_list):
    """Start the door on a free port. Yields a function that calls it."""
    gateway.conversations.clear()
    server = web_door.make_server(0, SECRET, ask=always("Hello from Buddy."))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:" + str(server.server_address[1])

    def call(method, path, body=None, secret=SECRET):
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(base + path, data=data, method=method)
        if secret:
            request.add_header("X-Worker-Secret", secret)
        request.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(request, timeout=10) as answer:
                return answer.status, json.loads(answer.read())
        except urllib.error.HTTPError as problem:
            return problem.code, json.loads(problem.read() or b"{}")

    call.base = base  # for checks that need raw bytes rather than JSON
    yield call
    server.shutdown()
    server.server_close()


def message(chat_id="app:u1", text_="hello", name="Asha"):
    return {"chat_id": chat_id, "name": name, "user_id": chat_id[4:], "text": text_}


def test_health_needs_no_secret(door):
    status, body = door("GET", "/health", secret=None)
    assert status == 200 and body["ok"] is True


def test_wrong_secret_is_401(door):
    assert door("POST", "/message", message(), secret="wrong")[0] == 401
    assert door("POST", "/message", message(), secret=None)[0] == 401
    assert door("GET", "/outbox?after=0", secret="wrong")[0] == 401


def test_message_returns_reply_and_is_recorded(door):
    status, body = door("POST", "/message", message())
    assert status == 200 and body["reply"] == "Hello from Buddy."
    lines = str(chatlog.lines_of("app:u1"))
    assert "Asha: hello" in lines
    assert "Hello from Buddy." in lines


def test_non_app_chat_id_is_400(door):
    assert door("POST", "/message", message(chat_id="12345"))[0] == 400


def test_empty_or_too_long_text_is_400(door):
    assert door("POST", "/message", message(text_="   "))[0] == 400
    assert door("POST", "/message", message(text_="x" * 4001))[0] == 400


def test_outbox_endpoint_returns_items(door):
    deliver.send_message("app:u1", "Reminder: bins out tonight")
    status, body = door("GET", "/outbox?after=0")
    assert status == 200
    assert [(i["chat_id"], i["text"]) for i in body["items"]] == [("app:u1", "Reminder: bins out tonight")]


def test_two_chats_stay_apart(door):
    results = []
    threads = [threading.Thread(target=lambda c=c, n=n: results.append(door("POST", "/message", message(chat_id=c, name=n))))
               for c, n in (("app:u1", "Asha"), ("app:u2", "Ravi"))]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert [r[0] for r in results] == [200, 200]
    assert "Asha" in str(chatlog.lines_of("app:u1")) and "Ravi" not in str(chatlog.lines_of("app:u1"))
    assert "Ravi" in str(chatlog.lines_of("app:u2")) and "Asha" not in str(chatlog.lines_of("app:u2"))


def test_reply_also_waits_in_outbox_so_a_late_reply_is_not_lost(door):
    status, body = door("POST", "/message", message())
    assert status == 200
    items = deliver.outbox_since(0)
    assert [(i["id"], i["chat_id"], i["text"]) for i in items] == [(body["outbox_id"], "app:u1", "Hello from Buddy.")]


def test_button_press_waits_its_turn(tmp_list, monkeypatch):
    """A Yes press runs a step; it must not run while another message is being handled."""
    import approvals
    import tools
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    monkeypatch.setattr(gateway.telegram, "answer_press", lambda *a, **k: None)
    question = {"chat_id": 111, "asker": "Asha", "asker_id": 111, "tool": "practice__pretend_order", "input": {}}
    monkeypatch.setattr(approvals, "answer", lambda data, presser: ("yes", question))
    monkeypatch.setattr(approvals, "retire", lambda q, outcome: None)
    seen = {}

    def run_tool(name, tool_input, context=None):
        # From another thread, try to take the turn. It must be busy.
        free = []

        def try_turn():
            got = gateway.TURN_LOCK.acquire(timeout=0.05)
            free.append(got)
            if got:
                gateway.TURN_LOCK.release()

        t = threading.Thread(target=try_turn)
        t.start()
        t.join()
        seen["free"] = free[0]
        return "ok"

    monkeypatch.setattr(tools, "run_tool", run_tool)
    gateway.conversations.clear()
    gateway.handle_press({"id": "p1", "from": {"id": 111}, "data": "yes:x"}, ask=always("Done."))
    assert seen["free"] is False


# ---- Threads: one person, several chats with Buddy ----

class Remembering:
    """A pretend model that notes what it was handed each time."""
    def __init__(self):
        self.seen = []

    def __call__(self, messages, tools=None):
        self.seen.append(str(messages))
        return text("Noted.")


def test_each_thread_hands_buddy_only_its_own_lines(tmp_list):
    gateway.conversations.clear()
    model = Remembering()
    gateway.answer_text("app:u1", "Asha", "u1", "the old chat line", ask=model)
    gateway.answer_text("app:u1", "Asha", "u1", "first thread line", ask=model, thread="7")
    gateway.answer_text("app:u1", "Asha", "u1", "second thread line", ask=model, thread="8")
    gateway.answer_text("app:u1", "Asha", "u1", "back in seven", ask=model, thread="7")
    gateway.conversations.clear()  # as after a restart: refilled from the chat log
    gateway.answer_text("app:u1", "Asha", "u1", "eight again", ask=model, thread="8")
    assert "old chat line" not in model.seen[1] and "first thread" not in model.seen[2]
    assert "first thread line" in model.seen[3] and "second thread" not in model.seen[3]
    assert "second thread line" in model.seen[4] and "first thread" not in model.seen[4]
    assert "Asha: the old chat line" in str(chatlog.lines_of("app:u1"))
    assert "first thread" not in str(chatlog.lines_of("app:u1"))
    assert "back in seven" in str(chatlog.lines_of("app:u1#7"))


def test_a_thread_still_acts_for_the_whole_person(tmp_list, monkeypatch):
    gateway.conversations.clear()
    seen = {}

    def fake_reply(messages, ask, stats, context):
        seen.update(context)
        stats.update(rounds=1, sent=0, from_cache=0)
        return "ok"
    monkeypatch.setattr(gateway, "reply", fake_reply)
    gateway.answer_text("app:u1", "Asha", "u1", "remind me at 6", thread="7")
    assert seen["chat_id"] == "app:u1"  # so reminders and routines are the person's, not the thread's


def test_look_back_searches_every_thread_of_the_person(tmp_list):
    chatlog.record("app:u1", "Asha: the plumber is Ramesh", "Noted.")
    chatlog.record("app:u1#7", "Asha: the gate code is 4411", "Noted.")
    chatlog.record("app:u2#7", "Ravi: my secret is pineapple", "Noted.")
    found = chatlog.look_back("app:u1", "plumber gate pineapple")
    assert "Ramesh" in found and "4411" in found and "Ravi" not in found


def test_latest_log_is_the_thread_spoken_in_last(tmp_list):
    assert chatlog.latest_log("app:u1") == "app:u1"
    chatlog.record("app:u1#7", "Asha: hi", "Hi.")
    chatlog.record("app:u1", "Asha: old", "Old.")
    chatlog.record("app:u10#9", "Someone else", "Hi.")
    assert chatlog.latest_log("app:u1") == "app:u1"
    chatlog.record("app:u1#8", "Asha: newer", "Newer.")
    assert chatlog.latest_log("app:u1") == "app:u1#8"


def test_message_in_a_thread_is_recorded_there_and_its_reply_names_the_thread(door):
    status, body = door("POST", "/message", {**message(), "thread": "12"})
    assert status == 200 and body["reply"] == "Hello from Buddy."
    assert "Asha: hello" in str(chatlog.lines_of("app:u1#12"))
    assert chatlog.lines_of("app:u1") == []
    assert [(i["id"], i["chat_id"]) for i in deliver.outbox_since(0)] == [(body["outbox_id"], "app:u1#12")]


def test_a_bad_thread_name_is_400(door):
    assert door("POST", "/message", {**message(), "thread": "../etc"})[0] == 400
    assert door("POST", "/message", {**message(), "thread": ""})[0] == 400
    assert door("POST", "/message", message(chat_id="app:u1#7"))[0] == 400


def test_a_kid_on_the_family_ipad_is_marked_as_a_child_for_buddy(door):
    status, body = door("POST", "/message", {**message(chat_id="app:kid:p1", name="Aarav", text_="when is my project due"), "kid": True})
    assert status == 200
    lines = str(chatlog.lines_of("app:kid:p1"))
    assert "Aarav: when is my project due" in lines
    assert "a child" in lines


def test_a_grown_up_is_not_marked_as_a_child(door):
    door("POST", "/message", message())
    assert "a child" not in str(chatlog.lines_of("app:u1"))


def test_a_key_the_ai_service_turns_away_is_explained_in_the_chat(tmp_list):
    """A cancelled or wrong key used to show only 'Something went wrong'. Now the family is told what to do."""
    import anthropic
    import httpx
    import model

    def refuses(messages, tools=None):
        answer = httpx.Response(401, request=httpx.Request("POST", "https://api.anthropic.com/v1/messages"))
        raise anthropic.AuthenticationError("invalid x-api-key", response=answer, body=None)

    gateway.conversations.clear()
    server = web_door.make_server(0, SECRET, ask=refuses)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        request = urllib.request.Request("http://127.0.0.1:" + str(server.server_address[1]) + "/message",
                                         data=json.dumps(message()).encode(), method="POST")
        request.add_header("X-Worker-Secret", SECRET)
        request.add_header("Content-Type", "application/json")
        with urllib.request.urlopen(request, timeout=10) as answer:
            status, body = answer.status, json.loads(answer.read())
    finally:
        server.shutdown()
        server.server_close()
    assert status == 200 and body["reply"] == model.KEY_REFUSED and "AI model" in body["reply"]
    assert body["outbox_id"] is None


def test_other_problems_still_say_something_went_wrong(tmp_list):
    def breaks(messages, tools=None):
        raise ValueError("boom")

    gateway.conversations.clear()
    server = web_door.make_server(0, SECRET, ask=breaks)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        request = urllib.request.Request("http://127.0.0.1:" + str(server.server_address[1]) + "/message",
                                         data=json.dumps(message()).encode(), method="POST")
        request.add_header("X-Worker-Secret", SECRET)
        request.add_header("Content-Type", "application/json")
        with pytest.raises(urllib.error.HTTPError) as problem:
            urllib.request.urlopen(request, timeout=10)
    finally:
        server.shutdown()
        server.server_close()
    assert problem.value.code == 500
