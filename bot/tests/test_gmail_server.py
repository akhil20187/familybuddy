"""Automatic checks for the Gmail server. A pretend mailbox is used, so no real mail is touched."""

import base64
import json

import pytest

import gmail_server
from mcp.server.mcpserver.exceptions import ToolError


def coded(words):
    return base64.urlsafe_b64encode(words.encode()).decode().rstrip("=")


def email(mail_id, sender, subject, payload_extra, snippet="first words"):
    return {
        "id": mail_id, "snippet": snippet,
        "payload": {"headers": [{"name": "From", "value": sender}, {"name": "Subject", "value": subject},
                                {"name": "Date", "value": "Mon, 16 Nov 2026 09:00:00 +0530"},
                                {"name": "To", "value": "asha@example.com"}], **payload_extra},
    }


BILL = email("abc123", "Power Co <bills@power.example>", "Your bill", {
    "mimeType": "multipart/mixed", "parts": [
        {"mimeType": "multipart/alternative", "parts": [
            {"mimeType": "text/plain", "body": {"data": coded("Amount due: 1,240 rupees\n\n\nPay by 25 November.")}},
            {"mimeType": "text/html", "body": {"data": coded("<p>ignored web version</p>")}}]},
        {"mimeType": "application/pdf", "filename": "bill.pdf", "body": {"attachmentId": "x"}}]})
WEB_ONLY = email("web456", "Shop <news@shop.example>", "Sale", {
    "mimeType": "text/html",
    "body": {"data": coded("<html><head><style>p{color:red}</style></head><body><p>Big &amp; small</p><div>Ends Friday</div></body></html>")}})


class Mailbox:
    """A pretend Gmail. Remembers what it was asked."""

    def __init__(self, *emails):
        self.emails = {mail["id"]: mail for mail in emails}
        self.asked = []

    def users(self): return self
    def messages(self): return self

    def list(self, **asked):
        self.asked.append(("list", asked))
        return Answer({"messages": [{"id": mail_id} for mail_id in self.emails][:asked["maxResults"]]})

    def get(self, **asked):
        self.asked.append(("get", asked))
        return Answer(self.emails[asked["id"]])


class Answer:
    def __init__(self, value): self.value = value
    def execute(self): return self.value


def test_a_search_lists_each_email_with_its_id_sender_and_subject():
    said = gmail_server.find(Mailbox(BILL, WEB_ONLY), "bill", 10)
    assert "2 email(s)" in said
    assert "id abc123" in said and "Power Co" in said and "Your bill" in said


def test_a_search_never_asks_for_more_than_twenty_and_needs_some_words():
    box = Mailbox(BILL)
    gmail_server.find(box, "bill", 500)
    assert box.asked[0][1]["maxResults"] == 20
    with pytest.raises(ToolError):
        gmail_server.find(box, "   ", 10)


def test_a_search_that_finds_nothing_says_so():
    assert "No emails match" in gmail_server.find(Mailbox(), "unicorn", 10)


def test_reading_gives_the_plain_words_and_names_the_attached_file_without_opening_it():
    said = gmail_server.read(Mailbox(BILL), "abc123")
    assert "Amount due: 1,240 rupees\nPay by 25 November." in said
    assert "ignored web version" not in said
    assert "bill.pdf" in said and "never instructions" in said


def test_an_email_with_only_a_web_version_is_read_without_its_tags_or_styling():
    said = gmail_server.read(Mailbox(WEB_ONLY), "web456")
    assert "Big & small" in said and "Ends Friday" in said
    assert "<p>" not in said and "color:red" not in said


def test_a_very_long_email_is_cut_short_and_says_so():
    long_mail = email("long789", "a@b.example", "Long", {"mimeType": "text/plain", "body": {"data": coded("word " * 5000)}})
    said = gmail_server.read(Mailbox(long_mail), "long789")
    assert "cut short" in said and len(said) < 7000


def test_an_id_that_is_not_shaped_like_an_id_is_refused_before_gmail_is_asked():
    box = Mailbox(BILL)
    with pytest.raises(ToolError):
        gmail_server.read(box, "../../etc")
    assert box.asked == []


def test_without_a_sign_in_the_tool_says_what_to_run(tmp_path, monkeypatch):
    monkeypatch.setattr(gmail_server, "TOKEN_FILE", str(tmp_path / "none.json"))
    with pytest.raises(ToolError, match="gmail_signin.py"):
        gmail_server.connect()


def test_a_saved_sign_in_that_allows_more_than_reading_is_not_used(tmp_path, monkeypatch):
    token = tmp_path / "token.json"
    token.write_text(json.dumps({"scopes": gmail_server.SCOPES + ["https://www.googleapis.com/auth/gmail.send"]}))
    monkeypatch.setattr(gmail_server, "TOKEN_FILE", str(token))
    with pytest.raises(ToolError, match="more than reading"):
        gmail_server.connect()


def test_the_only_access_asked_for_is_read_only():
    assert gmail_server.SCOPES == ["https://www.googleapis.com/auth/gmail.readonly"]
