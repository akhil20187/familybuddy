"""Buddy sends files into app chats: a screenshot, a download, a file at a web address, a Family paper.
The model is only told what was sent, never what is in it. Kids never get papers."""

import pytest

import browser
import deliver
import papers_list
import tools
from tests.test_browser import sent  # noqa: F401  (a pretend browser on a public page)

APP = "app:u1#3"
GROWN_UP = {"chat_id": APP, "sender": "Asha", "sender_id": "u1"}
KID = {"chat_id": "app:kid:p1#4", "sender": "Aarav", "sender_id": "kid:p1", "kid": True}
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 64
PDF = b"%PDF-1.7 homework sheet"


@pytest.fixture
def papers(monkeypatch):
    monkeypatch.setattr(papers_list, "PAPERS", [])
    monkeypatch.setattr(papers_list, "version", None)
    papers_list.apply({"version": "v1", "papers": [{"id": 12, "title": "Asha's passport", "person": "Asha"}]})


def the_outbox():
    return deliver.outbox_since(0)


def test_a_screenshot_now_reaches_an_app_chat(tmp_list, sent):  # noqa: F811
    sent.picture = PNG
    said = tools.run_tool("browser", {"action": "screenshot"}, GROWN_UP)
    [item] = the_outbox()
    assert item["chat_id"] == APP and item["file"]["mime"] == "image/png"
    assert "Sent" in said and "https://example.com/" in said


def test_download_sends_the_file_the_button_leads_to(tmp_list, sent, monkeypatch):  # noqa: F811
    pretend = browser.run_command

    def with_download(arguments, most=None, stdin=None):
        if arguments[0] == "download":
            open(arguments[-1], "wb").write(PDF)
            return "✓ Downloaded"
        return pretend(arguments, most)

    monkeypatch.setattr(browser, "run_command", with_download)
    said = tools.run_tool("browser", {"action": "download", "ref": "e5", "name": "homework.pdf"}, GROWN_UP)
    [item] = the_outbox()
    assert item["file"] == {"name": "homework.pdf", "mime": "application/pdf", "size": len(PDF)}
    assert "homework sheet" not in said and "homework.pdf" in said


def test_download_refuses_a_private_page(tmp_list, sent, monkeypatch):  # noqa: F811
    monkeypatch.setattr(browser, "look_up", lambda host: ["192.168.1.1"])
    said = tools.run_tool("browser", {"action": "download", "ref": "e5", "name": "x.pdf"}, GROWN_UP)
    assert the_outbox() == [] and "public" in said


class Answer:
    def __init__(self, status=200, data=b"", location=None):
        self.status_code, self.data, self.headers = status, data, ({"location": location} if location else {})
        self.is_redirect = location is not None

    def iter_content(self, size):
        for i in range(0, len(self.data), size):
            yield self.data[i:i + size]

    def close(self):
        pass


def test_fetch_sends_a_public_file(tmp_list, monkeypatch):
    monkeypatch.setattr(browser, "look_up", lambda host: ["93.184.216.34"])
    monkeypatch.setattr(tools.requests, "get", lambda url, **kw: Answer(data=PDF))
    said = tools.run_tool("fetch_file", {"url": "https://school.example/term.pdf", "caption": "Term dates"}, GROWN_UP)
    [item] = the_outbox()
    assert item["text"] == "Term dates" and item["file"]["name"] == "term.pdf"
    assert "Sent term.pdf" in said and "homework sheet" not in said


def test_fetch_refuses_a_home_network_address(tmp_list, monkeypatch):
    monkeypatch.setattr(tools.requests, "get", lambda url, **kw: pytest.fail("must not be fetched"))
    said = tools.run_tool("fetch_file", {"url": "http://192.168.1.5/x.pdf"}, GROWN_UP)
    assert the_outbox() == [] and "public" in said


def test_fetch_refuses_a_redirect_to_the_home_network(tmp_list, monkeypatch):
    def look_up(host):
        return ["10.0.0.2"] if host == "router.local" else ["93.184.216.34"]

    monkeypatch.setattr(browser, "look_up", look_up)
    monkeypatch.setattr(tools.requests, "get", lambda url, **kw: Answer(302, location="http://router.local/backup.pdf")
                        if "school" in url else pytest.fail("the redirect must not be followed"))
    said = tools.run_tool("fetch_file", {"url": "https://school.example/x.pdf"}, GROWN_UP)
    assert the_outbox() == [] and "public" in said


def test_fetch_stops_past_25_mb(tmp_list, monkeypatch):
    import chat_files
    monkeypatch.setattr(chat_files, "MAX_FILE_BYTES", 30)
    monkeypatch.setattr(browser, "look_up", lambda host: ["93.184.216.34"])
    monkeypatch.setattr(tools.requests, "get", lambda url, **kw: Answer(data=PDF + b"x" * 100))
    said = tools.run_tool("fetch_file", {"url": "https://school.example/big.pdf"}, GROWN_UP)
    assert the_outbox() == [] and "25 MB" in said


def test_a_grown_up_can_send_a_paper_by_title_or_number(tmp_list, papers):
    said = tools.run_tool("send_paper", {"paper": "asha's passport"}, GROWN_UP)
    assert the_outbox()[0]["paper"] == 12 and "Asha's passport" in said


def test_an_unknown_paper_lists_the_saved_ones(tmp_list, papers):
    said = tools.run_tool("send_paper", {"paper": "visa"}, GROWN_UP)
    assert the_outbox() == [] and "12: Asha's passport" in said


def test_a_kid_cannot_send_a_paper_even_by_number(tmp_list, papers):
    said = tools.run_tool("send_paper", {"paper": "12"}, KID)
    assert the_outbox() == [] and "grown-ups" in said


def test_send_paper_and_fetch_are_not_offered_to_kids():
    assert "send_paper" not in tools.KID_TOOLS and "fetch_file" not in tools.KID_TOOLS
    assert "fetch_file" in tools.WAYS_OUT  # a web address can carry words out


def test_files_and_papers_are_only_for_app_chats(tmp_list, papers):
    telegram_chat = {"chat_id": 900, "sender": "Asha", "sender_id": "111"}
    assert "app" in tools.run_tool("send_paper", {"paper": "12"}, telegram_chat)
    assert "app" in tools.run_tool("fetch_file", {"url": "https://school.example/x.pdf"}, telegram_chat)
    assert the_outbox() == []
