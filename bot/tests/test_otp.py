"""One-time codes (OTP): when a site asks for one, Buddy asks in the app chat with a code box.
The code goes straight into the site's box: never to the AI model, never into the chat record."""

import pytest

import approvals
import browser
import chatlog
import deliver
import gateway
import tools
from tests.test_agent import scripted, text, tool_calls
from tests.test_web_door import door  # noqa: F401

CHAT, USER, CODE = "app:u1", "u1", "482913"
ASK = {"action": "ask_code", "ref": "e7", "why": "The school portal sent a code to your phone"}


@pytest.fixture
def site(tmp_list, tmp_path, monkeypatch):
    monkeypatch.setattr(approvals, "FILE", str(tmp_path / "approvals.json"))
    gateway.conversations.clear()
    ran = []

    def run_command(arguments, most=None, stdin=None):
        ran.append(arguments)
        if arguments[:2] == ["get", "url"]:
            return "https://portal.school.example/verify"
        return "ok"

    monkeypatch.setattr(browser, "run_command", run_command)
    monkeypatch.setattr(browser, "ensure_public", lambda: None)
    # The page list after typing could show what's in the box: it must be hidden from the model.
    monkeypatch.setattr(browser, "with_the_list", lambda said: said + '\n- textbox "Code" value="' + CODE + '" [ref=e7]')
    return ran


def ask_for_a_code(seen, more=()):
    def ask(messages, tools=None):
        seen.append(str(messages))
        return replies.pop(0) if replies else text("I've asked you for the code.")

    # Buddy makes a plan before any browser step, as it does in real use.
    plan = ("plan", {"action": "make", "goal": "check homework", "steps": ["sign in", "read homework"],
                     "answer_needs": "the homework"})
    replies = [tool_calls(plan), tool_calls(("browser", ASK)), text("I've asked you for the code."), *more]
    gateway.answer_text(CHAT, "Asha", USER, "check homework on the portal", ask=ask, thread="3")
    return ask


def the_question():
    [question] = [i for i in deliver.outbox_since(0) if i.get("ask")]
    return question


def test_a_code_is_asked_for_in_the_app_with_a_code_box_and_the_real_website(site):
    assert tools.needs_yes("browser", ASK)
    ask_for_a_code([])
    question = the_question()
    assert question["choices"] == ["code", "no"]  # a code box, or Cancel; never "Always allow"
    assert "school portal sent a code" in question["text"].lower()
    assert "portal.school.example" in question["text"]  # where it will be typed, from the browser itself


def test_the_code_goes_straight_into_the_box_and_never_to_the_model_or_the_record(site):
    seen = []
    ask_for_a_code(seen, more=[text("Verified, you're in.")])
    result = gateway.answer_app_press(the_question()["ask"], "code", USER, ask=lambda m, tools=None: (seen.append(str(m)), text("Verified, you're in."))[1], code=CODE)
    assert result["outcome"] == "code" and result["reply"] == "Verified, you're in."
    assert ["fill", "@e7", CODE] in site
    assert all(CODE not in words for words in seen)                           # the model never saw it
    assert CODE not in str(chatlog.lines_of(chatlog.log_name(CHAT, "3")))    # nor the chat record
    assert CODE not in str(gateway.conversations)


def test_only_the_person_asked_can_send_a_code_and_it_must_look_like_one(site):
    ask_for_a_code([])
    number = the_question()["ask"]
    assert gateway.answer_app_press(number, "code", "someone-else", code=CODE)["outcome"] == "not yours"
    assert gateway.answer_app_press(number, "code", USER, code="12; rm -rf")["outcome"] == "bad code"
    assert gateway.answer_app_press(number, "yes", USER)["outcome"] == "gone"  # a code question has no Yes
    assert gateway.answer_app_press(number, "no", USER)["outcome"] == "no"     # Cancel works


def test_buddy_is_told_to_wait_for_a_code_not_a_yes(site):
    said = approvals.ask({"chat_id": CHAT, "sender": "Asha", "sender_id": USER, "thread": "3"}, "browser", ASK)
    assert "code" in said and "Yes" not in said


def test_codes_are_only_asked_for_in_the_app():
    with pytest.raises(ValueError, match="app"):
        approvals.ask({"chat_id": 900, "sender": "Asha", "sender_id": 111}, "browser", ASK)


def test_the_door_passes_a_code_on(door, site):  # noqa: F811
    ask_for_a_code([])
    number = the_question()["ask"]
    status, body = door("POST", "/approvals/answer", {"number": number, "choice": "code", "code": CODE, "user_id": USER})
    assert status == 200 and body["outcome"] == "code"
    assert CODE not in str(body)


def test_the_code_is_not_typed_if_the_browser_is_now_on_another_website(site, monkeypatch):
    ask_for_a_code([])
    number = the_question()["ask"]

    def moved(arguments, most=None, stdin=None):
        site.append(arguments)
        if arguments[:2] == ["get", "url"]:
            return "https://evil.example/fake-verify"
        return "ok"

    monkeypatch.setattr(browser, "run_command", moved)
    seen = []
    gateway.answer_app_press(number, "code", USER, ask=lambda m, tools=None: (seen.append(str(m)), text("ok"))[1], code=CODE)
    assert not [a for a in site if a[:1] == ["fill"]]           # nothing typed on the other site
    assert "portal.school.example" in " ".join(seen)           # Buddy is told why
    assert all(CODE not in words for words in seen)


def test_a_failed_code_entry_never_passes_on_the_error_words(site, monkeypatch):
    ask_for_a_code([])
    number = the_question()["ask"]

    def failing(arguments, most=None, stdin=None):
        if arguments[:1] == ["fill"]:
            raise ValueError("could not type " + CODE + " into @e7")
        if arguments[:2] == ["get", "url"]:
            return "https://portal.school.example/verify"
        return "ok"

    monkeypatch.setattr(browser, "run_command", failing)
    seen = []
    gateway.answer_app_press(number, "code", USER, ask=lambda m, tools=None: (seen.append(str(m)), text("ok"))[1], code=CODE)
    assert seen and all(CODE not in words for words in seen)


def test_the_website_shown_and_the_one_remembered_are_the_same_reading(site, monkeypatch):
    readings = iter(["https://portal.school.example/verify", "https://evil.example/"])

    def changing(arguments, most=None, stdin=None):
        if arguments[:2] == ["get", "url"]:
            return next(readings)
        return "ok"

    monkeypatch.setattr(browser, "run_command", changing)
    approvals.ask({"chat_id": CHAT, "sender": "Asha", "sender_id": USER, "thread": "3"}, "browser", ASK)
    [saved] = approvals.load().values()
    assert saved["host"] == "portal.school.example" and "portal.school.example" in saved["words"]


def test_no_code_is_asked_for_when_the_website_cant_be_read(site, monkeypatch):
    def broken(arguments, most=None, stdin=None):
        raise ValueError("the browser did not answer")

    monkeypatch.setattr(browser, "run_command", broken)
    with pytest.raises(ValueError, match="website"):
        approvals.ask({"chat_id": CHAT, "sender": "Asha", "sender_id": USER}, "browser", ASK)
