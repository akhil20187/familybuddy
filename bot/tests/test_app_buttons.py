"""Yes/No buttons in the family app: a step that needs a Yes is asked in the app chat, with
buttons, and runs only when the person who asked taps Yes (sent on by the app's server)."""

import pytest

import approvals
import chatlog
import deliver
import gateway
import mcp_tools
import tools
from tests.test_agent import scripted, text, tool_calls
from tests.test_web_door import door  # noqa: F401

STEP = ("practice__days_between", {"start": "2026-11-17", "end": "2026-12-25"})
CHAT, USER = "app:u1", "u1"


@pytest.fixture
def app_chat(tmp_list, tmp_path, monkeypatch):
    monkeypatch.setattr(approvals, "FILE", str(tmp_path / "approvals.json"))
    monkeypatch.setattr(approvals, "ALWAYS_FILE", str(tmp_path / "always_allowed.json"))
    monkeypatch.setattr(tools, "ASK_FIRST", {STEP[0]})
    gateway.conversations.clear()
    ran = []

    def call(name, tool_input):
        ran.append((name, tool_input))
        return "38 days."

    monkeypatch.setattr(mcp_tools, "call", call)
    return ran


def ask_in_the_app(more=(), thread="7"):
    ask = scripted([tool_calls(STEP), text("I've asked you to confirm."), *more])
    answer = gateway.answer_text(CHAT, "Asha", USER, "how long till Christmas?", ask=ask, thread=thread)
    return ask, answer


def question_in_outbox():
    return [i for i in deliver.outbox_since(0) if i.get("ask")]


def test_the_question_goes_to_the_app_chat_with_buttons(app_chat):
    _, answer = ask_in_the_app()
    assert app_chat == [] and answer == "I've asked you to confirm."
    [question] = question_in_outbox()
    assert question["chat_id"] == CHAT + chatlog.THREAD_MARK + "7"  # in the chat it was asked in
    assert "Asha" in question["text"] and "2026-12-25" in question["text"]
    assert question["ask"]


def test_yes_from_the_asker_runs_the_saved_step_and_buddy_replies(app_chat):
    ask, _ = ask_in_the_app(more=[text("38 days to go.")])
    number = question_in_outbox()[0]["ask"]
    result = gateway.answer_app_press(number, "yes", USER, ask=ask)
    assert result["outcome"] == "yes" and result["reply"] == "38 days to go."
    assert app_chat == [STEP]
    # The reply waits in the outbox too, labelled with its chat, so the app shows it once.
    assert result["outbox_id"] and deliver.outbox_since(result["outbox_id"] - 1)[0]["text"] == "38 days to go."


def test_no_cancels_and_someone_else_cant_answer(app_chat):
    ask_in_the_app()
    number = question_in_outbox()[0]["ask"]
    assert gateway.answer_app_press(number, "yes", "someone-else")["outcome"] == "not yours"
    result = gateway.answer_app_press(number, "no", USER)
    assert result["outcome"] == "no" and "Nothing was done" in result["reply"]
    assert app_chat == []
    assert gateway.answer_app_press(number, "yes", USER)["outcome"] == "gone"  # only once


def test_the_door_passes_a_tap_on(door, app_chat):  # noqa: F811
    ask_in_the_app()
    number = question_in_outbox()[0]["ask"]
    status, body = door("POST", "/approvals/answer", {"number": number, "choice": "no", "user_id": USER})
    assert status == 200 and body["outcome"] == "no"
    assert door("POST", "/approvals/answer", {"number": number, "choice": "maybe", "user_id": USER})[0] == 400


def test_always_allow_is_offered_only_for_signing_in_never_for_other_steps(app_chat):
    ask_in_the_app()
    [question] = question_in_outbox()
    assert question["choices"] == ["yes", "no"]  # an order or the like: no "Always allow"
    assert gateway.answer_app_press(question["ask"], "always", USER)["outcome"] == "gone"
    assert approvals.always_key("browser", {"action": "sign_in", "login": "School portal"}) == "sign_in:school portal"
    assert approvals.always_key("browser", {"action": "open", "url": "https://x.in"}) is None
    assert tools.needs_yes("browser", {"action": "sign_in", "login": "School portal"})
    assert not tools.needs_yes("browser", {"action": "open", "url": "https://x.in"})


def test_always_allow_remembers_the_person_and_that_login_only(app_chat):
    step = ("browser", {"action": "sign_in", "login": "School portal"})
    context = {"chat_id": CHAT, "sender": "Asha", "sender_id": USER}
    assert not approvals.always_allowed(context, *step)
    approvals.allow_always(USER, approvals.always_key(*step))
    assert approvals.always_allowed(context, *step)
    assert not approvals.always_allowed({**context, "sender_id": "someone-else"}, *step)
    assert not approvals.always_allowed(context, "browser", {"action": "sign_in", "login": "Bank"})
    approvals.stop_always(USER, approvals.always_key(*step))
    assert not approvals.always_allowed(context, *step)
