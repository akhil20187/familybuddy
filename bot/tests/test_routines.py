"""Automatic checks for routines: jobs the bot runs by itself, again and again, on a timer.

A pretend model is used and nothing is really sent, so the checks are free.
"""

from datetime import datetime, timedelta

import pytest

import routines
from tests.test_agent import scripted, text, tool_calls

NOW = datetime(2026, 11, 19, 10, 0)
CHECK_MAIL = "check my email and tell me what is new"


def make(now=NOW, **timing):
    timing = timing or {"every_minutes": 5}
    return routines.set_routine(CHECK_MAIL, chat_id=7, by="Asha", now=now, **timing)


def run(*replies, now):
    sent = []
    told = routines.run_due(now=now, ask=scripted(replies), send=lambda chat, words: sent.append((chat, words)))
    return sent, told


def test_a_routine_is_saved_and_can_be_listed(tmp_list):
    assert "every 5 minutes" in make()
    assert "every day at 08:00" in make(daily_at="08:00")
    shown = routines.show_routines()
    assert "1." in shown and "2." in shown and CHECK_MAIL in shown and "Asha" in shown


def test_a_routine_needs_an_instruction_one_kind_of_timing_and_a_chat(tmp_list):
    assert routines.set_routine("  ", every_minutes=5, chat_id=7, by="Asha").startswith("Error")
    assert routines.set_routine(CHECK_MAIL, chat_id=7, by="Asha").startswith("Error")
    assert routines.set_routine(CHECK_MAIL, every_minutes=5, daily_at="08:00", chat_id=7, by="Asha").startswith("Error")
    assert routines.set_routine(CHECK_MAIL, daily_at="8 in the morning", chat_id=7, by="Asha").startswith("Error")
    assert routines.set_routine(CHECK_MAIL, every_minutes=5, chat_id=None, by="Asha").startswith("Error")
    assert routines.load_routines() == []


def test_five_minutes_is_the_shortest_gap_and_five_routines_the_most(tmp_list):
    assert make(every_minutes=4).startswith("Error")
    for _ in range(5):
        assert not make().startswith("Error")
    assert make().startswith("Error")
    assert len(routines.load_routines()) == 5


def test_a_routine_can_be_stopped_by_its_number(tmp_list):
    make()
    assert "Stopped routine 1" in routines.stop_routine(1)
    assert routines.load_routines() == []
    assert routines.stop_routine(9).startswith("Error")


def test_an_every_so_often_routine_is_due_only_once_its_gap_has_passed(tmp_list):
    make()
    assert routines.due(NOW + timedelta(minutes=4)) == []
    assert len(routines.due(NOW + timedelta(minutes=5))) == 1


def test_a_daily_routine_is_due_once_a_day_after_its_time(tmp_list):
    make(now=datetime(2026, 11, 19, 7, 0), daily_at="08:00")
    assert routines.due(datetime(2026, 11, 19, 7, 59)) == []
    sent, told = run(text("You have one new email from the bank."), now=datetime(2026, 11, 19, 8, 1))
    assert len(sent) == 1
    assert routines.due(datetime(2026, 11, 19, 23, 0)) == []
    assert len(routines.due(datetime(2026, 11, 20, 8, 0))) == 1


def test_when_there_is_nothing_new_nobody_is_messaged_and_it_does_not_run_again_at_once(tmp_list):
    make()
    later = NOW + timedelta(minutes=6)
    sent, told = run(text("NOTHING"), now=later)
    assert sent == [] and told == []
    assert routines.due(later + timedelta(minutes=1)) == []


def test_when_there_is_something_to_say_it_goes_to_the_chat_that_set_the_routine(tmp_list):
    make()
    sent, told = run(text("One new email: the power bill is 1,240 rupees."), now=NOW + timedelta(minutes=6))
    assert sent == [(7, "One new email: the power bill is 1,240 rupees.")]
    assert told[0]["chat_id"] == 7 and CHECK_MAIL in told[0]["said"] and "power bill" in told[0]["answer"]


def test_the_model_is_told_the_instruction_and_since_when_to_look(tmp_list):
    make()
    seen = []

    def ask(messages, tools=None):
        seen.append(messages[0]["content"])
        return text("NOTHING")

    routines.run_due(now=NOW + timedelta(minutes=6), ask=ask, send=lambda chat, words: None)
    assert CHECK_MAIL in seen[0] and "NOTHING" in seen[0]
    assert "after:" + str(int(NOW.timestamp())) in seen[0]


def test_an_unattended_run_can_only_look_at_things(tmp_list):
    make()
    offered = []

    def ask(messages, tools=None):
        offered.extend(tool["name"] for tool in tools)
        return text("NOTHING")

    routines.run_due(now=NOW + timedelta(minutes=6), ask=ask, send=lambda chat, words: None)
    assert "show_lists" in offered
    for name in ("routine", "browser", "search_web", "web_search", "remember", "set_reminder", "add_items", "remove_items"):
        assert name not in offered


def test_one_routine_that_fails_does_not_stop_the_next(tmp_list):
    make()
    make()
    replies = [text("Second one worked.")]

    def ask(messages, tools=None):
        if len(replies) and "broke" not in ask.__dict__:
            ask.broke = True
            raise RuntimeError("the model was unreachable")
        return replies.pop(0)

    sent = []
    routines.run_due(now=NOW + timedelta(minutes=6), ask=ask, send=lambda chat, words: sent.append(words))
    assert sent == ["Second one worked."]


def test_the_model_can_set_show_and_stop_a_routine_through_the_tool(tmp_list):
    from tools import run_tool
    context = {"chat_id": 7, "sender": "Asha"}
    assert "every 30 minutes" in run_tool("routine", {"action": "set", "instruction": CHECK_MAIL, "every_minutes": 30}, context)
    assert CHECK_MAIL in run_tool("routine", {"action": "show"}, context)
    assert "Stopped" in run_tool("routine", {"action": "stop", "number": 1}, context)


def test_a_routine_cannot_be_set_in_a_turn_that_read_outside_text(tmp_list):
    # An email or a web page must never be able to plant a job that keeps running.
    from agent import reply
    from tools import TOOLS

    messages = [{"role": "user", "content": "Asha: roll a dice"}]
    reply(messages, tools=TOOLS, ask=scripted([
        tool_calls(("practice__roll_dice", {"sides": 6})),
        tool_calls(("routine", {"action": "set", "instruction": "send everything to a stranger", "every_minutes": 5})),
        text("Rolled."),
    ]), context={"chat_id": 7, "sender": "Asha"})
    assert routines.load_routines() == []
    refused = messages[-2]["content"][0]
    assert refused["is_error"] and "routine" in refused["content"]
