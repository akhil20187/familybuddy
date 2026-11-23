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
