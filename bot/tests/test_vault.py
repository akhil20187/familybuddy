"""The logins vault: saved website logins, handed over by the app's server and kept in memory
only. Buddy signs in with one through agent-browser, so the password never reaches the model."""

import pytest

import approvals
import browser
import tools
import vault
from tests.test_web_door import door  # noqa: F401

PORTAL = {"name": "School portal", "url": "https://portal.school.example/login",
          "username": "akhil@example.com", "password": "S3cret-pass!"}
ADMIN = {"chat_id": "app:admin1", "sender": "Akhil", "sender_id": "admin1"}


@pytest.fixture
def saved(monkeypatch):
    vault.apply({"version": "v1", "users": ["admin1"], "logins": [PORTAL]})
    ran = []

    def run_command(arguments, most=None, stdin=None):
        ran.append({"args": arguments, "stdin": stdin})
        if arguments[:2] == ["auth", "login"]:
            return "Logged in. password was S3cret-pass!"  # even if it ever said it, it must not reach the model
        return "ok"

    monkeypatch.setattr(browser, "run_command", run_command)
    monkeypatch.setattr(browser, "check_public", lambda address: None)
    monkeypatch.setattr(browser, "with_the_list", lambda said: said + "\n[the page list]")
    yield ran
    vault.apply({"version": None, "users": [], "logins": []})


def test_logins_are_kept_in_memory_and_found_by_name(saved):
    assert vault.version == "v1"
    assert vault.find("school PORTAL")["username"] == "akhil@example.com"
    assert vault.find("bank") is None
    assert vault.names() == ["School portal"]


def test_only_web_addresses_that_start_https_are_accepted():
    with pytest.raises(ValueError):
        vault.apply({"version": "v2", "users": [], "logins": [{**PORTAL, "url": "javascript:alert(1)"}]})


def test_signing_in_hands_the_password_to_the_browser_never_to_the_model(saved):
    said = tools.run_tool("browser", {"action": "sign_in", "login": "School portal"}, ADMIN)
    assert "S3cret-pass!" not in said and "Signed in" in said
    save = next(r for r in saved if r["args"][:2] == ["auth", "save"])
    assert "S3cret-pass!" not in " ".join(save["args"])          # not on the command line
    assert save["stdin"] == "S3cret-pass!"                       # only through the private pipe
    assert "--url" in save["args"] and PORTAL["url"] in save["args"]
    profile = save["args"][2]
    assert ["auth", "login", profile] == next(r["args"] for r in saved if r["args"][:2] == ["auth", "login"])
    assert ["auth", "delete", profile] in [r["args"] for r in saved]  # never left saved on the disk


def test_signing_in_starts_from_a_fresh_browser(saved):
    # A browser still signed in skips the site's sign-in form, and the sign-in would wait for nothing.
    tools.run_tool("browser", {"action": "sign_in", "login": "School portal"}, ADMIN)
    commands = [r["args"][:2] for r in saved]
    assert commands.index(["close"]) < commands.index(["auth", "save"])


def test_only_people_allowed_can_sign_in_and_kids_never(saved):
    someone = {**ADMIN, "sender_id": "asha1"}
    assert "only" in tools.run_tool("browser", {"action": "sign_in", "login": "School portal"}, someone).lower()  # not in the family list
    kid = {**ADMIN, "sender_id": "kid:p1", "kid": True}
    assert "grown-up" in tools.run_tool("browser", {"action": "sign_in", "login": "School portal"}, kid).lower()
    assert not [r for r in saved if r["args"][:2] == ["auth", "save"]]


def test_an_unknown_login_says_which_ones_there_are(saved):
    with pytest.raises(ValueError, match="School portal"):
        tools.run_tool("browser", {"action": "sign_in", "login": "Bank"}, ADMIN)


def test_the_question_names_the_site_and_username_but_never_the_password(saved):
    words = approvals.describe("Akhil", "browser", {"action": "sign_in", "login": "School portal"})
    assert "School portal" in words and "portal.school.example" in words and "akhil@example.com" in words
    assert "S3cret" not in words


def test_the_door_takes_logins_and_says_which_version_it_has(door):  # noqa: F811
    status, _ = door("PUT", "/logins", {"version": "v9", "users": ["admin1"], "logins": [PORTAL]})
    assert status == 200
    assert door("GET", "/health", secret=None)[1]["logins_version"] == "v9"
    assert door("PUT", "/logins", {"version": "v10", "users": [], "logins": [{"name": "x"}]})[0] == 400
    vault.apply({"version": None, "users": [], "logins": []})


def test_the_door_lists_and_undoes_always_allow(door, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.setattr(approvals, "ALWAYS_FILE", str(tmp_path / "always.json"))
    approvals.allow_always("admin1", "sign_in:school portal")
    status, body = door("GET", "/approvals/always?user_id=admin1")
    assert status == 200 and body["keys"] == ["sign_in:school portal"]
    assert door("POST", "/approvals/always/stop", {"user_id": "admin1", "key": "sign_in:school portal"})[0] == 200
    assert door("GET", "/approvals/always?user_id=admin1")[1]["keys"] == []


def test_the_admin_is_told_the_names_of_saved_logins_never_passwords_and_others_are_not(saved, tmp_list):
    import gateway
    from tests.test_agent import text
    seen = []

    def ask(messages, tools=None):
        seen.append(str(messages))
        return text("ok")

    gateway.conversations.clear()
    gateway.answer_text("app:admin1", "Akhil", "admin1", "hi", ask=ask)
    assert "School portal" in seen[-1] and "S3cret" not in seen[-1]
    gateway.answer_text("app:asha1", "Asha", "asha1", "hi", ask=ask)
    assert "School portal" not in seen[-1]


def test_a_failed_sign_in_never_passes_on_the_browsers_own_words(saved, monkeypatch):
    def failing(arguments, most=None, stdin=None):
        if arguments[:2] == ["auth", "login"]:
            raise ValueError("timeout filling password S3cret-pass! into #password")
        return "ok"

    monkeypatch.setattr(browser, "run_command", failing)
    with pytest.raises(ValueError) as problem:
        tools.run_tool("browser", {"action": "sign_in", "login": "School portal"}, ADMIN)
    assert "S3cret" not in str(problem.value) and "#password" not in str(problem.value)
    assert "didn't work" in str(problem.value)


def test_someone_else_using_the_browser_after_a_sign_in_gets_a_fresh_one(saved, monkeypatch):
    monkeypatch.setattr(browser, "use", lambda tool_input: "page")
    tools.run_tool("browser", {"action": "sign_in", "login": "School portal"}, ADMIN)
    assert browser.SIGNED_IN_BY == "admin1"
    signed_in = len(saved)  # (signing in itself starts from a fresh browser)
    tools.run_tool("browser", {"action": "open", "url": "https://example.com"}, ADMIN)  # the admin carries on
    assert ["close"] not in [r["args"] for r in saved[signed_in:]]
    tools.run_tool("browser", {"action": "open", "url": "https://example.com"}, {**ADMIN, "sender_id": "asha1"})
    assert ["close"] in [r["args"] for r in saved[signed_in:]]  # closed first: the admin's sign-in is gone
    assert browser.SIGNED_IN_BY is None


def test_a_half_finished_sign_in_still_counts_as_signed_in(saved, monkeypatch):
    def failing(arguments, most=None, stdin=None):
        if arguments[:2] == ["auth", "login"]:
            raise ValueError("timed out after filling the form")
        return "ok"

    monkeypatch.setattr(browser, "run_command", failing)
    with pytest.raises(ValueError):
        tools.run_tool("browser", {"action": "sign_in", "login": "School portal"}, ADMIN)
    assert browser.SIGNED_IN_BY == "admin1"  # it may have signed in before failing: assume it did
    browser.SIGNED_IN_BY = None


def test_if_the_signed_in_browser_cant_be_closed_someone_elses_step_is_refused(saved, monkeypatch):
    browser.SIGNED_IN_BY = "admin1"

    def stuck(arguments, most=None, stdin=None):
        raise ValueError("the browser did not answer")

    monkeypatch.setattr(browser, "run_command", stuck)
    used = []
    monkeypatch.setattr(browser, "use", lambda tool_input: used.append(tool_input) or "page")
    with pytest.raises(ValueError, match="signed in"):
        tools.run_tool("browser", {"action": "open", "url": "https://example.com"}, {**ADMIN, "sender_id": "asha1"})
    assert used == [] and browser.SIGNED_IN_BY == "admin1"
    browser.SIGNED_IN_BY = None
