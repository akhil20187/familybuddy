"""Automatic checks for the door's list, notes and AI-settings pages, used by the app's screens."""

import os

import lists
import memory
import model
from tests.test_web_door import door, message  # noqa: F401  (door is a fixture)


def test_lists_page_shows_each_list_with_its_count(door):
    lists.add_items("groceries", ["milk", "eggs"])
    lists.add_items("repairs", ["geyser"])
    status, body = door("GET", "/lists")
    assert status == 200
    family = {"shared": "family", "people": [], "owner": None, "canChange": False}
    assert body["lists"] == [{"name": "groceries", "label": "groceries", "count": 2, "done": 0, "archived": False, **family},
                             {"name": "repairs", "label": "repairs", "count": 1, "done": 0, "archived": False, **family}]


def test_one_list_shows_items_with_who_added_them(door):
    status, _ = door("POST", "/lists/groceries/add", {"items": ["Milk"], "by": "Asha"})
    assert status == 200
    status, body = door("GET", "/lists/groceries")
    assert status == 200
    item = body["items"][0]
    assert (item["name"], item["by"]) == ("milk", "Asha")
    assert item["added"]


def test_a_missing_list_is_empty_not_an_error(door):
    assert door("GET", "/lists/nothing-here") == (200, {"name": "nothing-here", "label": "nothing-here", "items": [], "shared": "family",
                                                        "people": [], "owner": None, "canChange": False})


def test_ticking_an_item_takes_it_off(door):
    lists.add_items("groceries", ["milk", "eggs"])
    status, _ = door("POST", "/lists/groceries/remove", {"items": ["milk"]})
    assert status == 200
    assert lists.names("groceries") == ["eggs"]


def test_list_pages_need_the_secret(door):
    assert door("GET", "/lists", secret="wrong")[0] == 401
    assert door("POST", "/lists/groceries/add", {"items": ["x"], "by": "A"}, secret=None)[0] == 401


def test_bad_add_is_400(door):
    assert door("POST", "/lists/groceries/add", {"items": "milk", "by": "A"})[0] == 400
    assert door("POST", "/lists/groceries/add", {"items": [""], "by": "A"})[0] == 400


def test_notes_page_shows_the_family_facts(door):
    fact = memory.add("Dadi", "health", "Avoids sugar.", "buddy")
    assert door("GET", "/notes") == (200, {"facts": [fact]})


def test_a_grown_up_adds_changes_and_deletes_a_fact(door):
    status, body = door("POST", "/notes", {"person": "Aarav", "kind": "health", "text": "Allergic to peanuts."})
    assert status == 200 and body["fact"]["by"] == "grown-up"
    tag = body["fact"]["id"]
    status, body = door("POST", "/notes/" + tag + "/edit", {"text": "Allergic to cashews."})
    assert status == 200 and (body["fact"]["text"], body["fact"]["person"]) == ("Allergic to cashews.", "Aarav")
    assert memory.notes() == ["Allergic to cashews."]
    assert door("POST", "/notes/" + tag + "/remove") == (200, {"ok": True})
    assert memory.facts() == []


def test_a_fact_deleted_elsewhere_is_a_plain_404(door):
    for path in ("/notes/abc123/edit", "/notes/abc123/remove", "/notes/../x/edit"):
        status, body = door("POST", path, {"text": "x"})
        assert status == 404 and "gone" in body["error"]


def test_a_bad_fact_is_400_and_nothing_is_saved(door):
    assert door("POST", "/notes", {"person": "Dadi", "kind": "health", "text": "  "})[0] == 400
    status, body = door("POST", "/notes", {"person": "Dadi", "kind": "mood", "text": "Happy."})
    assert status == 400 and body["error"].startswith("Pick a kind")
    assert memory.facts() == []


def test_fact_pages_need_the_secret(door):
    assert door("GET", "/notes", secret="wrong")[0] == 401
    assert door("POST", "/notes", {"person": "Dadi", "kind": "food", "text": "x"}, secret=None)[0] == 401


def test_ai_settings_change_the_model_in_memory_only(door, monkeypatch, tmp_path):
    import ai_settings
    # Set first, so the check puts every value back afterwards and nothing leaks into other checks.
    for key in ("MODEL_PROVIDER", "SARVAM_API_KEY", "SARVAM_MODEL"):
        monkeypatch.setenv(key, "")
    monkeypatch.setattr(ai_settings, "version", None)
    monkeypatch.chdir(tmp_path)  # so nothing written to disk could hide among the bot's files
    status, body = door("PUT", "/ai", {"version": "v1", "provider": "sarvam", "model": "sarvam-m", "key": "sk-test-123"})
    assert status == 200
    assert os.environ["MODEL_PROVIDER"] == "sarvam"
    assert os.environ["SARVAM_API_KEY"] == "sk-test-123"
    assert os.environ["SARVAM_MODEL"] == "sarvam-m"
    assert list(tmp_path.iterdir()) == []
    assert door("GET", "/health", secret=None)[1] == {"ok": True, "ai_version": "v1", "logins_version": None,
                                                          "papers_version": None}


def test_unknown_ai_provider_is_400(door):
    assert door("PUT", "/ai", {"version": "v2", "provider": "mystery", "key": "x"})[0] == 400


def test_chat_additions_record_who_added(tmp_list):
    import tools
    tools.run_tool("add_items", {"list": "groceries", "items": ["rice"]}, {"chat_id": "app:u1", "sender": "Ravi"})
    item = lists.load_all()["groceries"][0]
    assert item["by"] == "Ravi"


def test_the_model_cannot_choose_who_added_an_item(tmp_list):
    import tools
    tools.run_tool("add_items", {"list": "groceries", "items": [{"name": "cake", "by": "Dadi"}]},
                   {"chat_id": "app:u1", "sender": "Ravi"})
    assert lists.load_all()["groceries"][0]["by"] == "Ravi"


def test_ticking_from_the_app_keeps_the_item_with_who_ticked_it(door):
    lists.add_items("groceries", ["milk"])
    assert door("POST", "/lists/groceries/tick", {"items": ["milk"], "by": "Ravi"})[0] == 200
    assert door("GET", "/lists/groceries")[1]["items"][0]["done"]["by"] == "Ravi"
    assert door("POST", "/lists/groceries/untick", {"items": ["milk"]})[0] == 200
    assert not door("GET", "/lists/groceries")[1]["items"][0]["done"]


def test_archive_bought_clear_and_archive_list_from_the_app(door):
    lists.add_items("groceries", ["milk", "eggs"])
    lists.tick_items("groceries", ["milk"], by="Ravi")
    assert door("POST", "/lists/groceries/archive-done", {})[0] == 200
    assert door("GET", "/lists")[1]["lists"][0]["done"] == 0
    assert door("POST", "/lists/groceries/clear", {})[0] == 200
    assert door("GET", "/lists")[1]["lists"][0]["count"] == 0
    assert door("POST", "/lists/groceries/archive", {})[0] == 200
    assert door("GET", "/lists")[1]["lists"][0]["archived"] is True
    assert door("POST", "/lists/groceries/unarchive", {})[0] == 200
    assert door("GET", "/lists")[1]["lists"][0]["archived"] is False


def test_files_can_be_read_by_claude_while_chat_stays_local(door, monkeypatch):
    import ai_settings
    import model
    for key in ("MODEL_PROVIDER", "FILE_MODEL_PROVIDER", "ANTHROPIC_API_KEY", "LOCAL_MODEL"):
        monkeypatch.setenv(key, "")
    monkeypatch.setattr(ai_settings, "version", None)
    status, _ = door("PUT", "/ai", {"version": "v3", "provider": "local", "model": "qwen3.5:4b",
                                    "file_provider": "claude", "file_key": "sk-ant-files"})
    assert status == 200
    assert os.environ["MODEL_PROVIDER"] == "local"
    assert os.environ["FILE_MODEL_PROVIDER"] == "claude"
    assert os.environ["ANTHROPIC_API_KEY"] == "sk-ant-files"
    import claude_model, local_model
    monkeypatch.setattr(claude_model, "ask", lambda messages, tools=None: "claude")
    monkeypatch.setattr(local_model, "ask", lambda messages, tools=None: "local")
    assert model.ask_for_files([]) == "claude"
    assert model.ask_model([]) == "local"


def test_files_use_the_chat_model_by_default(monkeypatch):
    import model
    import local_model
    monkeypatch.setenv("MODEL_PROVIDER", "local")
    monkeypatch.setenv("FILE_MODEL_PROVIDER", "")
    monkeypatch.setattr(local_model, "ask", lambda messages, tools=None: "local")
    assert model.ask_for_files([]) == "local"
