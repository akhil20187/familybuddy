"""Automatic checks for the plan: the list of steps the model must write before it browses,
and the gate that holds its reply back until every step is closed.

A pretend model and a pretend browser are used, so nothing real is opened.
"""

import pytest

import agent
from tests.test_agent import scripted, text, tool_calls

PLAN = ("plan", {"action": "make", "goal": "Find the price", "answer_needs": "the price in rupees",
                 "steps": ["open the shop", "read the product page"]})
OPEN = ("browser", {"action": "open", "url": "https://shop.example"})
READ = ("browser", {"action": "read"})


def done(step, found="saw it"):
    return ("plan", {"action": "done", "step": step, "found": found})


@pytest.fixture
def steps_run(monkeypatch, tmp_list):
    """A pretend browser. Gives back the list of browser steps that really ran."""
    ran = []

    def run(name, tool_input, context=None):
        ran.append(tool_input.get("action"))
        if tool_input.get("action") == "fail":
            raise ValueError("the page did not load")
        return "the page says the price is 100 rupees"

    monkeypatch.setattr(agent, "run_tool", run)
    return ran


def ask(*replies):
    messages = [{"role": "user", "content": "Asha: what does it cost?"}]
    return agent.reply(messages, ask=scripted(replies)), messages


def results(messages):
    """Every tool answer the model was given, in order."""
    return [piece for message in messages if isinstance(message["content"], list)
            for piece in message["content"] if isinstance(piece, dict) and piece.get("type") == "tool_result"]


def test_the_browser_is_refused_until_a_plan_is_made(steps_run):
    answer, messages = ask(tool_calls(OPEN), text("Sorry."))
    assert steps_run == []
    assert "plan" in results(messages)[0]["content"] and results(messages)[0]["is_error"]


def test_a_finished_plan_lets_the_reply_through_unchanged(steps_run):
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(OPEN), tool_calls(done(1), READ), tool_calls(done(2)), text("It costs 100 rupees."))
    assert steps_run == ["open", "read"]
    assert answer == "It costs 100 rupees."


def test_a_reply_with_steps_still_open_is_held_back_and_the_model_is_told_which(steps_run):
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(OPEN), tool_calls(done(1)),
        text("It costs 100 rupees, I think."),          # too early: step 2 is open
        tool_calls(READ), tool_calls(done(2)), text("It costs 100 rupees."))
    assert answer == "It costs 100 rupees."
    told = [m["content"] for m in messages if m["role"] == "user" and isinstance(m["content"], str)]
    assert any("not sent" in words and "read the product page" in words and "open the shop" not in words
               for words in told)


def test_after_two_pushes_the_reply_goes_out_and_says_what_was_not_finished(steps_run):
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(OPEN), tool_calls(done(1)),
        text("It costs 100."), text("It costs 100."), text("It costs 100."))
    assert answer.startswith("It costs 100.")
    assert "I did not finish" in answer and "read the product page" in answer


def test_a_step_cannot_be_marked_done_when_no_browsing_happened_since_the_last_one(steps_run):
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(OPEN), tool_calls(done(1)), tool_calls(done(2)),
        text("Done."), text("Done."), text("Done."))
    refused = results(messages)[3]
    assert refused.get("is_error") and "browser" in refused["content"]
    assert "I did not finish" in answer and "read the product page" in answer


def test_a_step_marked_done_in_the_same_breath_as_its_browsing_does_not_count(steps_run):
    # The model wrote 'done' before it had seen what the page said.
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(OPEN, done(1)), text("Done."), text("Done."), text("Done."))
    assert results(messages)[2].get("is_error")
    assert "open the shop" in answer


def test_a_failed_browser_step_is_not_work(steps_run):
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(("browser", {"action": "fail"})), tool_calls(done(1)),
        text("Done."), text("Done."), text("Done."))
    assert results(messages)[2].get("is_error")


def test_a_step_can_be_closed_as_could_not_but_only_with_a_reason(steps_run):
    could_not = ("plan", {"action": "could_not", "step": 2, "reason": "the page asked for a sign-in"})
    no_reason = ("plan", {"action": "could_not", "step": 2})
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(OPEN), tool_calls(done(1), no_reason), tool_calls(could_not),
        text("I opened the shop but the product page asked for a sign-in."))
    assert results(messages)[3].get("is_error")
    assert answer == "I opened the shop but the product page asked for a sign-in."


def test_a_plan_needs_steps_and_what_the_answer_must_contain(steps_run):
    empty = ("plan", {"action": "make", "goal": "Find the price", "answer_needs": "the price", "steps": []})
    vague = ("plan", {"action": "make", "goal": "Find the price", "steps": ["open the shop"]})
    answer, messages = ask(tool_calls(empty, vague), text("Sorry."))
    assert all(result.get("is_error") for result in results(messages))


def test_a_message_that_needs_no_browser_needs_no_plan(steps_run):
    answer, messages = ask(text("Hello Asha!"))
    assert answer == "Hello Asha!"


def test_when_the_plan_tool_is_not_on_offer_the_browser_is_not_held_back(steps_run):
    import browser
    messages = [{"role": "user", "content": "Asha: open it"}]
    agent.reply(messages, ask=scripted([tool_calls(OPEN), text("Opened.")]), tools=[browser.TOOL])
    assert steps_run == ["open"]


def test_once_a_reply_was_held_back_the_plan_cannot_be_thrown_away_and_started_again(steps_run):
    # Tried with Gemma on a shop: told a step was open, it wrote the same plan again and
    # redid every step from the top, twice, until it ran out of turns.
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(OPEN), tool_calls(done(1)), text("It costs 100."),
        tool_calls(PLAN), text("It costs 100."), text("It costs 100."))
    assert results(messages)[3].get("is_error") and "could_not" in results(messages)[3]["content"]


def test_an_answer_already_written_is_not_lost_when_the_model_then_gets_stuck(steps_run):
    # Tried with Gemma: it had a fair answer, was pushed to finish, went round in circles,
    # and the family would have got only "I got stuck".
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(OPEN), tool_calls(done(1)), text("It costs 100."),
        *[tool_calls(READ)] * 10)
    assert answer.startswith("It costs 100.")
    assert "I did not finish" in answer and "read the product page" in answer


def test_typing_pressing_and_dragging_may_repeat_without_being_called_stuck(steps_run):
    # Tried with Gemma on a drawing site: it typed five lines with Enter between them, and
    # the fifth Enter ended the turn as "stuck". Those steps change the page even when the
    # words that come back are the same, so repeating them is not going round in circles.
    enter = ("browser", {"action": "press", "key": "Enter"})
    box = ("browser", {"action": "drag", "x1": 100, "y1": 100, "x2": 300, "y2": 300})
    tool = ("browser", {"action": "click", "ref": "e28"})  # choosing the arrow tool before each arrow
    answer, messages = ask(
        tool_calls(PLAN), tool_calls(OPEN), tool_calls(*[enter] * 6, *[box] * 6, *[tool] * 6),
        tool_calls(done(1), ("plan", {"action": "could_not", "step": 2, "reason": "no product page"})), text("Drawn."))
    assert answer == "Drawn."
