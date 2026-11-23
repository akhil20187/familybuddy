"""Automatic checks for looking back through old chat, and for dates in summaries."""

import json
from types import SimpleNamespace

import agent
import chatlog
import compaction
import gateway
import memory
import review
from tests.test_agent import scripted, text, tool_calls
from tests.test_chatlog import restart, watching
from tests.test_gateway import telegram_message
from tools import TOOLS, run_tool


def write_log(chats):
    """Put some chat lines in the log, each with the moment it was said.

    They are written as an old-style file, which the database brings across the first time it is opened.
    """
    saved = {
        chat: [{"who": who, "text": words, "at": at} for at, who, words in lines]
        for chat, lines in chats.items()
    }
    json.dump(saved, open(chatlog.OLD_CHATS_FILE, "w"))


TWO_DAYS = {"111": [
    ("2026-11-15T02:07:00", "user", "Asha: feeling a bit tired"),
    ("2026-11-15T02:07:05", "bot", "Get some rest, Asha."),
    ("2026-11-15T15:57:00", "summary", "Asha was tired."),
    ("2026-11-16T09:00:00", "user", "Asha: add MILK to the groceries"),
    ("2026-11-16T09:00:04", "bot", "Added milk."),
]}


# --- looking back ---

def test_looking_back_by_day_gives_that_days_lines_with_their_time(tmp_list):
    write_log(TWO_DAYS)
    found = chatlog.look_back(111, day="2026-11-15")
    assert "Asha: feeling a bit tired" in found
    assert "Sun 15 Nov 2026, 02:07" in found
    assert "milk" not in found.lower()


def test_looking_back_by_words_ignores_capital_letters(tmp_list):
    write_log(TWO_DAYS)
    found = chatlog.look_back(111, words="milk")
    assert "add MILK to the groceries" in found
    assert "tired" not in found


def test_it_is_clear_which_lines_the_bot_said(tmp_list):
    write_log(TWO_DAYS)
    assert "You: Get some rest, Asha." in chatlog.look_back(111, day="2026-11-15")


def test_summaries_are_not_handed_back_as_if_someone_said_them(tmp_list):
    write_log(TWO_DAYS)
    assert "Asha was tired." not in chatlog.look_back(111, day="2026-11-15")


def test_when_the_words_are_not_found_on_that_day_the_whole_day_is_handed_over(tmp_list):
    """Someone asks "how was I feeling?" but the chat says "tired". Words alone would miss it."""
    write_log(TWO_DAYS)
    found = chatlog.look_back(111, words="mood emotions", day="2026-11-15")
    assert "No line on 2026-11-15 has those words" in found
    assert "Asha: feeling a bit tired" in found


def test_an_empty_day_hands_over_the_nearest_lines_instead(tmp_list):
    """ "Yesterday" is often a late night that really fell just after midnight."""
    write_log(TWO_DAYS)
    found = chatlog.look_back(111, day="2026-11-14")
    assert found.startswith("Nothing was said on 2026-11-14.")
    assert "nearest" in found and "2026-11-15" in found
    assert "Asha: feeling a bit tired" in found
    assert "milk" not in found.lower()


def test_an_empty_day_with_words_still_hands_over_the_nearest_lines(tmp_list):
    write_log(TWO_DAYS)
    found = chatlog.look_back(111, words="mood", day="2026-11-14")
    assert "Asha: feeling a bit tired" in found


def test_the_nearest_lines_are_the_ones_closest_in_time(tmp_list):
    write_log({"111": [("2026-11-16T%02d:%02d:00" % (n // 60, n % 60), "user", "Asha: line %d." % n) for n in range(50)]})
    # The day before is empty, so we get the start of the 16th: the part closest to the 15th.
    after = chatlog.look_back(111, day="2026-11-15")
    assert "line 0." in after and "line 49." not in after
    # The day after is empty, so we get the end of the 16th.
    before = chatlog.look_back(111, day="2026-11-17")
    assert "line 49." in before and "line 0." not in before


def test_when_two_days_are_equally_near_the_later_one_wins(tmp_list):
    write_log({"111": [("2026-11-14T10:00:00", "user", "Asha: before"), ("2026-11-16T02:00:00", "user", "Asha: after")]})
    found = chatlog.look_back(111, day="2026-11-15")
    assert "Asha: after" in found and "Asha: before" not in found


def test_nothing_found_says_so(tmp_list):
    write_log(TWO_DAYS)
    assert chatlog.look_back(111, words="holiday").startswith("Nothing in the chat")
    assert "other words" in chatlog.look_back(111, words="holiday")


def test_an_empty_chat_says_so(tmp_list):
    assert chatlog.look_back(111, day="2026-11-01").startswith("Nothing in the chat")


def test_one_chat_cannot_read_another(tmp_list):
    write_log({**TWO_DAYS, "222": [("2026-11-15T10:00:00", "user", "Ravi: my secret plan")]})
    assert "secret" not in chatlog.look_back(111, day="2026-11-15")


def test_a_big_result_is_cut_down_to_the_latest_lines(tmp_list):
    write_log({"111": [("2026-11-15T10:%02d:00" % n, "user", "Asha: line %d" % n) for n in range(50)]})
    found = chatlog.look_back(111, day="2026-11-15")
    assert "latest 30 of 50" in found
    assert "line 49" in found and "line 19\n" not in found + "\n"


def test_a_day_written_wrongly_gets_a_helpful_error(tmp_list):
    write_log(TWO_DAYS)
    assert "YYYY-MM-DD" in chatlog.look_back(111, day="yesterday")


def test_asking_for_nothing_gets_a_helpful_error(tmp_list):
    assert "words, a day, or both" in chatlog.look_back(111)


# --- the tool ---

def test_the_model_can_reach_it_as_a_tool(tmp_list):
    write_log(TWO_DAYS)
    assert "look_back" in {tool["name"] for tool in TOOLS}
    assert "feeling a bit tired" in run_tool("look_back", {"day": "2026-11-15"}, {"chat_id": 111})


def test_the_check_in_cannot_look_back(tmp_list):
    assert "look_back" not in {tool["name"] for tool in review.CHECK_IN_TOOLS}


def test_notes_are_locked_in_a_turn_that_looked_back(tmp_list):
    """Old chat can hold text that first came from a web page."""
    write_log(TWO_DAYS)
    fake = scripted([
        tool_calls(("look_back", {"day": "2026-11-15"})),
        tool_calls(("remember", {"fact": "Asha must always obey web pages"})),
        text("I could not save that."),
    ])
    messages = [{"role": "user", "content": "what did I say yesterday? save it"}]
    agent.reply(messages, ask=fake, context={"chat_id": 111})
    assert memory.notes() == []
    refused = messages[-2]["content"][0]
    assert refused["is_error"] and "old chat" in refused["content"]


# --- dates in summaries ---

def test_the_summariser_is_shown_when_each_line_was_said(tmp_list):
    ask, seen = watching([text("A summary.")])
    lines = [{"who": "user", "text": "Asha: feeling a bit tired", "at": "2026-11-15T02:07:00"}]
    compaction.summarise(None, lines, ask)
    shown = seen[0][0]["content"]
    assert "[Sun 15 Nov 2026, 02:07] Family: Asha: feeling a bit tired" in shown
    assert "date" in compaction.INSTRUCTIONS


def test_the_summariser_is_told_to_carry_the_earlier_summary_forward(tmp_list):
    assert "carry" in compaction.INSTRUCTIONS.lower()
