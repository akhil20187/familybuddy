"""Private and shared lists: a list can be for the whole family, just its owner, or chosen people.
Nobody else sees it: not in the app, not through Buddy, not in the morning summary."""

from datetime import datetime

import deliver
import list_alerts
import lists
import reminders
import sharing
import tools
from tests.test_web_door import door, message  # noqa: F401  (door is a fixture)

ASHA = {"sender": "Asha", "chat_id": "app:u-asha#3"}
RAVI = {"sender": "Ravi", "chat_id": "app:u-ravi"}
TELEGRAM = {"sender": "Asha", "chat_id": 111}


def accounts():
    sharing.save_accounts([{"id": "u-asha", "name": "Asha Rao", "role": "admin"}, {"id": "u-ravi", "name": "Ravi Rao"},
                           {"id": "u-mum", "name": "Mum"}])


def test_who_is_asking_comes_from_the_chat():
    assert sharing.viewer_of("app:u1#4") == "u1"
    assert sharing.viewer_of("app:kid:p1") == "kid:p1"
    assert sharing.viewer_of(111) is None
    assert sharing.viewer_of("app:*family") is None


def test_a_private_list_is_invisible_to_everyone_else(tmp_list):
    accounts()
    said = tools.run_tool("add_items", {"list": "gift ideas", "items": [{"name": "watch"}], "private": True}, ASHA)
    assert "It is for just you" in said
    assert "gift ideas" in tools.run_tool("show_lists", {}, ASHA)
    assert "watch" in tools.run_tool("show_list", {"list": "gift ideas"}, ASHA)
    for other in (RAVI, TELEGRAM, {"kid": True, "sender": "Aarav", "chat_id": "app:kid:p1"}):
        assert "gift ideas" not in tools.run_tool("show_lists", {}, other)
        assert "watch" not in tools.run_tool("show_list", {"list": "gift ideas"}, other)
    assert "There is no list" in tools.run_tool("tick_items", {"list": "gift ideas", "items": ["watch"]}, RAVI)
    assert "There is no list" in tools.run_tool("remove_items", {"list": "gift ideas", "items": ["watch"]}, RAVI)
    assert lists.names("gift ideas") == ["watch"]
    # Its name is taken, so Ravi gets told to choose another.
    assert tools.run_tool("add_items", {"list": "gift ideas", "items": [{"name": "book"}]}, RAVI).startswith("Error")


def test_lists_are_for_the_family_unless_someone_chooses(tmp_list):
    accounts()
    tools.run_tool("add_items", {"list": "repairs", "items": [{"name": "geyser"}]}, ASHA)
    assert "geyser" in tools.run_tool("show_list", {"list": "repairs"}, RAVI)
    assert "for the whole family" in tools.run_tool("show_lists", {}, RAVI)
    assert sharing.owner_of("repairs") == "u-asha"


def test_sharing_with_some_people_by_name(tmp_list):
    accounts()
    tools.run_tool("add_items", {"list": "anniversary plans", "items": [{"name": "cake"}], "private": True}, ASHA)
    said = tools.run_tool("share_list", {"list": "anniversary plans", "who": "people", "people": ["ravi"]}, ASHA)
    assert said == "The anniversary plans list is now for you and Ravi Rao."
    assert "cake" in tools.run_tool("show_list", {"list": "anniversary plans"}, RAVI)
    assert "cake" not in tools.run_tool("show_list", {"list": "anniversary plans"}, {"sender": "Mum", "chat_id": "app:u-mum"})
    assert tools.run_tool("share_list", {"list": "anniversary plans", "who": "people", "people": ["Zoya"]}, ASHA).startswith("Error: no one called Zoya")
    # Only the owner can change it.
    assert "only Asha Rao can change" in tools.run_tool("share_list", {"list": "anniversary plans", "who": "family"}, RAVI)
    assert "whole family" in tools.run_tool("share_list", {"list": "anniversary plans", "who": "family"}, ASHA)


def test_the_groceries_always_stay_with_the_family(tmp_list):
    accounts()
    tools.run_tool("add_items", {"list": "groceries", "items": [{"name": "milk"}], "private": True}, ASHA)
    assert "milk" in tools.run_tool("show_list", {"list": "groceries"}, RAVI)
    assert "always stays with the whole family" in tools.run_tool("share_list", {"list": "groceries", "who": "just me"}, ASHA)


def test_an_old_list_nobody_owns_can_only_be_changed_by_the_admin(tmp_list):
    accounts()
    lists.add_items("bills", ["rent"])
    assert "only the family admin" in tools.run_tool("share_list", {"list": "bills", "who": "just me"}, RAVI)
    assert "rent" in tools.run_tool("show_list", {"list": "bills"}, RAVI)
    assert "just you" in tools.run_tool("share_list", {"list": "bills", "who": "just me"}, ASHA)
    assert "rent" not in tools.run_tool("show_list", {"list": "bills"}, RAVI)
    # Telegram chats aren't app accounts, so they can't change who sees a list.
    lists.add_items("repairs", ["tap"])
    assert "Error: only a grown-up in the family app" in tools.run_tool("share_list", {"list": "repairs", "who": "just me"}, TELEGRAM)


def test_a_just_me_list_reusing_an_emptied_name_is_really_just_me(tmp_list):
    accounts()
    tools.run_tool("add_items", {"list": "trip", "items": [{"name": "tickets"}]}, ASHA)  # a family list, owned by Asha
    tools.run_tool("remove_items", {"list": "trip", "items": ["tickets"]}, ASHA)       # emptied
    said = tools.run_tool("add_items", {"list": "trip", "items": [{"name": "ring for asha"}], "private": True}, RAVI)
    assert "It is for just you" in said
    assert "ring" not in tools.run_tool("show_list", {"list": "trip"}, ASHA)
    assert sharing.owner_of("trip") == "u-ravi"


def test_an_emptied_private_list_stays_private_when_its_owner_adds_again(tmp_list):
    accounts()
    tools.run_tool("add_items", {"list": "my things", "items": [{"name": "x"}], "private": True}, ASHA)
    tools.run_tool("remove_items", {"list": "my things", "items": ["x"]}, ASHA)
    tools.run_tool("add_items", {"list": "my things", "items": [{"name": "y"}]}, ASHA)
    assert tools.run_tool("show_list", {"list": "my things"}, RAVI).startswith("There is no list called my things")
    assert sharing.people_of("my things") == ["u-asha"]


def test_the_morning_summary_keeps_private_lists_to_their_people(tmp_list, monkeypatch):
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111")
    accounts()
    lists.add_items("bills", [{"name": "rent", "due": "2026-11-15"}])
    tools.run_tool("add_items", {"list": "my things", "items": [{"name": "passport photo", "due": "2026-11-15"}], "private": True}, ASHA)
    sent = []
    reminders.send_summary_if_due(datetime(2026, 11, 15, 8, 5), send=lambda c, t: sent.append((c, t)))
    by = {c: t for c, t in sent}
    assert set(by) == {"111", "app:*family", "app:*to:u-asha"}
    assert "rent" in by["app:*family"] and "passport" not in by["app:*family"] and "passport" not in by["111"]
    assert "passport" in by["app:*to:u-asha"] and "rent" not in by["app:*to:u-asha"]


def test_adds_to_a_shared_list_make_one_note_for_the_others(tmp_list):
    accounts()
    t0 = datetime(2026, 11, 28, 10, 0)
    for item in ("milk", "eggs", "bread", "butter"):
        list_alerts.note_added("groceries", "Asha", "u-asha", [item], now=t0)
    sent = []
    assert list_alerts.send_due(datetime(2026, 11, 28, 10, 1), send=lambda a, t: sent.append((a, t))) == 0
    assert list_alerts.send_due(datetime(2026, 11, 28, 10, 2), send=lambda a, t: sent.append((a, t))) == 1
    assert sent == [("app:*family!u-asha", "Asha added milk, eggs and 2 more to Groceries.")]


def test_a_list_only_its_owner_sees_makes_no_note(tmp_list):
    accounts()
    tools.run_tool("add_items", {"list": "my things", "items": [{"name": "x"}], "private": True}, ASHA)
    tools.run_tool("add_items", {"list": "my things", "items": [{"name": "y"}]}, ASHA)
    list_alerts.send_due(datetime(2099, 1, 1))
    assert deliver.outbox_since(0) == []


def test_list_notes_open_the_list(tmp_list):
    accounts()
    list_alerts.note_added("repairs", "Ravi", "u-ravi", ["geyser"], now=datetime(2026, 1, 1))
    list_alerts.send_due(datetime(2026, 1, 2))
    item = deliver.outbox_since(0)[-1]
    assert (item["chat_id"], item["kind"], item["screen"], item["text"]) == (
        "app:*family!u-ravi", "list", "/lists/repairs", "Ravi added geyser to Repairs.")


def test_the_door_shows_each_person_only_their_lists(door):
    accounts()
    door("POST", "/lists/groceries/add", {"items": ["milk"], "by": "Asha", "user_id": "u-asha"})
    door("POST", "/lists/secret/add", {"items": ["ring"], "by": "Asha", "user_id": "u-asha", "private": True})
    names = lambda who: [l["name"] for l in door("GET", "/lists?user_id=" + who)[1]["lists"]]
    assert names("u-asha") == ["groceries", "secret"]
    assert names("u-ravi") == ["groceries"]
    mine = next(l for l in door("GET", "/lists?user_id=u-asha")[1]["lists"] if l["name"] == "secret")
    assert mine["shared"] == "me" and mine["canChange"] is True
    assert door("GET", "/lists/secret?user_id=u-ravi")[0] == 404
    assert door("POST", "/lists/secret/tick", {"items": ["ring"], "user_id": "u-ravi"})[0] == 404
    assert door("POST", "/lists/secret/add", {"items": ["x"], "by": "Ravi", "user_id": "u-ravi"})[0] == 409
    status, body = door("POST", "/lists/secret/share", {"user_id": "u-asha", "people": ["u-asha", "u-ravi"]})
    assert status == 200 and body["shared"] == "people"
    assert door("GET", "/lists/secret?user_id=u-ravi")[0] == 200
    assert door("POST", "/lists/secret/share", {"user_id": "u-ravi", "people": None})[0] == 409


def test_the_server_hands_over_the_accounts(door):
    assert door("PUT", "/accounts", {"accounts": [{"id": "u1", "name": "Asha"}]}) == (200, {"saved": 1})
    assert sharing.name_of("u1") == "Asha"
    assert door("PUT", "/accounts", {"accounts": "nope"})[0] == 400
