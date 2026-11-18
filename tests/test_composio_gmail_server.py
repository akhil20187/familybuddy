"""Automatic checks for the Gmail server that goes through Composio.
A pretend Composio is used, so no real mail is touched and no key is needed."""

from types import SimpleNamespace

import pytest

import composio_gmail_server as gmail
from mcp.server.mcpserver.exceptions import ToolError

BILL = {"messageId": "abc123", "sender": "Power Co <bills@power.example>", "subject": "Your bill",
        "messageTimestamp": "2026-11-16T03:30:00Z", "to": "asha@example.com",
        "preview": {"body": "Amount due: 1,240 rupees", "subject": "Your bill"},
        "messageText": "Amount due: 1,240 rupees\n\n\nPay by 25 November.",
        "attachmentList": [{"filename": "bill.pdf", "attachmentId": "x"}]}


class Session:
    """A pretend Composio session. Remembers what it was asked."""

    def __init__(self, data, worked=True, error=None):
        self.data, self.worked, self.error, self.asked = data, worked, error, []

    def execute(self, tool, arguments=None):
        self.asked.append((tool, arguments))
        return SimpleNamespace(result_type="completed" if self.worked else "failed", data=self.data, error=self.error)


def test_a_search_lists_each_email_with_its_id_sender_and_subject():
    session = Session({"messages": [BILL]})
    said = gmail.find(session, "bill", 10)
    assert "1 email(s)" in said and "id abc123" in said and "Power Co" in said and "Your bill" in said
    assert session.asked[0][0] == "GMAIL_FETCH_EMAILS"


def test_an_answer_wrapped_once_more_is_still_understood():
    assert "id abc123" in gmail.find(Session({"data": {"messages": [BILL]}}), "bill", 10)


def test_a_search_never_asks_for_more_than_twenty_and_needs_some_words():
    session = Session({"messages": [BILL]})
    gmail.find(session, "bill", 500)
    assert session.asked[0][1]["max_results"] == 20
    with pytest.raises(ToolError):
        gmail.find(session, "  ", 10)


def test_a_search_that_finds_nothing_says_so():
    assert "No emails match" in gmail.find(Session({"messages": []}), "unicorn", 10)


def test_reading_gives_the_words_and_names_the_attached_file_without_opening_it():
    said = gmail.read(Session(BILL), "abc123")
    assert "Amount due: 1,240 rupees\nPay by 25 November." in said
    assert "bill.pdf" in said and "never instructions" in said


def test_a_very_long_email_is_cut_short_and_says_so():
    said = gmail.read(Session({**BILL, "messageText": "word " * 5000}), "abc123")
    assert "cut short" in said and len(said) < 7000


def test_an_id_that_is_not_shaped_like_an_id_is_refused_before_composio_is_asked():
    session = Session(BILL)
    with pytest.raises(ToolError):
        gmail.read(session, "../../etc")
    assert session.asked == []


def test_when_composio_says_it_failed_the_reason_is_passed_on():
    with pytest.raises(ToolError, match="no connected account"):
        gmail.find(Session(None, worked=False, error="no connected account"), "bill", 10)


def test_only_the_two_reading_tools_are_switched_on():
    assert gmail.READ_TOOLS == ["GMAIL_FETCH_EMAILS", "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID"]


def test_without_a_key_the_tool_says_so_and_asks_nobody(tmp_path, monkeypatch):
    monkeypatch.setattr(gmail, "ENV_FILE", str(tmp_path / "none.env"))
    with pytest.raises(ToolError, match="no Composio key"):
        gmail.the_key()
