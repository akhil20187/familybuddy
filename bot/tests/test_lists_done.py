"""Checks for ticking items off, archiving, and grocery sections."""

import lists
import tools


def names_open(list_name):
    return [i["name"] for i in lists.full_items(list_name) if not i.get("done") and not i.get("archived")]


def test_ticking_keeps_the_item_and_says_who_and_when(tmp_list):
    lists.add_items("groceries", ["milk", "eggs"], by="Asha")
    lists.tick_items("groceries", ["milk"], by="Ravi")
    milk = next(i for i in lists.full_items("groceries") if i["name"] == "milk")
    assert milk["done"]["by"] == "Ravi" and milk["done"]["at"]
    assert names_open("groceries") == ["eggs"]


def test_unticking_puts_it_back(tmp_list):
    lists.add_items("groceries", ["milk"])
    lists.tick_items("groceries", ["milk"], by="Ravi")
    lists.untick_items("groceries", ["milk"])
    assert names_open("groceries") == ["milk"]


def test_buddy_only_sees_whats_left(tmp_list):
    lists.add_items("groceries", ["milk", "eggs"])
    lists.tick_items("groceries", ["milk"], by="Ravi")
    assert lists.names("groceries") == ["eggs"]
    assert "milk" not in lists.show_list("groceries").split("Bought")[0]


def test_adding_a_bought_item_again_puts_it_back_on_the_list(tmp_list):
    lists.add_items("groceries", ["milk"])
    lists.tick_items("groceries", ["milk"], by="Ravi")
    lists.add_items("groceries", ["milk"], by="Asha")
    milk = lists.full_items("groceries")[0]
    assert not milk.get("done") and milk["by"] == "Asha"


def test_archiving_bought_items_hides_them_but_keeps_them(tmp_list):
    lists.add_items("groceries", ["milk", "eggs"])
    lists.tick_items("groceries", ["milk"], by="Ravi")
    lists.archive_done("groceries")
    milk = next(i for i in lists.full_items("groceries") if i["name"] == "milk")
    assert milk["archived"]
    assert names_open("groceries") == ["eggs"]


def test_a_list_can_be_archived_and_brought_back(tmp_list):
    lists.add_items("jaipur packing", ["sunscreen"])
    lists.set_list_archived("jaipur packing", True)
    assert {"name": "jaipur packing", "count": 1, "done": 0, "archived": True} in lists.summary()
    lists.set_list_archived("jaipur packing", False)
    assert next(s for s in lists.summary() if s["name"] == "jaipur packing")["archived"] is False


def test_adding_to_an_archived_list_brings_it_back(tmp_list):
    lists.add_items("jaipur packing", ["sunscreen"])
    lists.set_list_archived("jaipur packing", True)
    lists.add_items("jaipur packing", ["hat"])
    assert next(s for s in lists.summary() if s["name"] == "jaipur packing")["archived"] is False


def test_summary_counts_whats_left_and_whats_bought(tmp_list):
    lists.add_items("groceries", ["milk", "eggs", "bread"])
    lists.tick_items("groceries", ["milk"], by="Ravi")
    assert lists.summary() == [{"name": "groceries", "count": 2, "done": 1, "archived": False}]


def test_groceries_are_sorted_into_sections(tmp_list):
    lists.add_items("groceries", ["milk", "Annapurna atta", "bananas", "toothpaste", "mystery thing"])
    sections = {i["name"]: i["section"] for i in lists.full_items("groceries")}
    assert sections == {
        "milk": "Dairy and eggs",
        "annapurna atta": "Staples",
        "bananas": "Fruit and veg",
        "toothpaste": "Personal care",
        "mystery thing": "Other",
    }


def test_buddy_can_choose_the_section(tmp_list):
    tools.run_tool("add_items", {"list": "groceries", "items": [{"name": "ghee", "section": "Dairy and eggs"}]}, {"sender": "Asha"})
    assert lists.full_items("groceries")[0]["section"] == "Dairy and eggs"


def test_an_unknown_section_from_buddy_falls_back_to_the_word_list(tmp_list):
    tools.run_tool("add_items", {"list": "groceries", "items": [{"name": "rice", "section": "Spaceship"}]}, {"sender": "Asha"})
    assert lists.full_items("groceries")[0]["section"] == "Staples"


def test_other_lists_have_no_sections(tmp_list):
    lists.add_items("repairs", ["cupboard"])
    assert lists.full_items("repairs")[0].get("section") is None


def test_the_model_cannot_mark_things_done_by_adding(tmp_list):
    tools.run_tool("add_items", {"list": "groceries", "items": [{"name": "milk", "done": {"by": "x", "at": "y"}}]}, {"sender": "Asha"})
    assert not lists.full_items("groceries")[0].get("done")


def test_buddy_ticks_with_the_tick_tool(tmp_list):
    lists.add_items("groceries", ["milk"])
    said = tools.run_tool("tick_items", {"list": "groceries", "items": ["milk"]}, {"sender": "Ravi"})
    assert "milk" in said
    assert lists.full_items("groceries")[0]["done"]["by"] == "Ravi"


def test_clearing_a_list_tidies_everything_away_and_it_can_be_filled_again(tmp_list):
    lists.add_items("groceries", ["milk", "eggs", "bread"])
    lists.tick_items("groceries", ["milk"], by="Ravi")
    lists.clear_list("groceries")
    assert names_open("groceries") == []
    assert all(i["archived"] for i in lists.full_items("groceries"))
    assert lists.summary() == [{"name": "groceries", "count": 0, "done": 0, "archived": False}]
    lists.add_items("groceries", ["eggs"], by="Asha")
    assert names_open("groceries") == ["eggs"]


def test_show_list_with_everything_ticked_still_knows_the_list(tmp_list):
    lists.add_items("groceries", ["milk"])
    lists.tick_items("groceries", ["milk"], by="Ravi")
    said = lists.show_list("groceries")
    assert "no list called" not in said
    assert "milk" in said  # mentioned as bought


def test_older_grocery_items_get_a_section_when_shown(tmp_list):
    import json
    with open(lists.LISTS_FILE, "w") as f:
        json.dump({"groceries": [{"name": "paneer", "due": None, "fields": {}}]}, f)
    assert lists.full_items("groceries")[0]["section"] == "Dairy and eggs"


def test_editing_an_item_changes_its_name_and_amount_and_keeps_who_added_it(tmp_list):
    lists.add_items("groceries", ["apple 3"], by="Asha")
    said = lists.edit_item("groceries", "apple 3", "Apple, 3")
    item = lists.full_items("groceries")[0]
    assert (item["name"], item["fields"], item["by"], item["section"]) == ("apple", {"quantity": "3"}, "Asha", "Fruit and veg")
    assert "apple" in said


def test_editing_into_a_name_already_on_the_list_is_refused(tmp_list):
    lists.add_items("groceries", ["apple", "apple 3"])
    try:
        lists.edit_item("groceries", "apple 3", "apple")
        assert False, "should refuse"
    except ValueError as problem:
        assert "already on the list" in str(problem)
    assert sorted(lists.names("groceries")) == ["apple", "apple 3"]


def test_editing_on_other_lists_keeps_the_text_after_a_comma_as_a_note(tmp_list):
    lists.add_items("repairs", ["cupboard"])
    lists.edit_item("repairs", "cupboard", "Cupboard door, hinge loose")
    item = lists.full_items("repairs")[0]
    assert (item["name"], item["fields"]) == ("cupboard door", {"note": "hinge loose"})


def test_door_edit_and_delete(tmp_list):
    import threading
    import web_door
    from tests.test_web_door import SECRET, always
    import json, urllib.request
    server = web_door.make_server(0, SECRET, ask=always("x"))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:" + str(server.server_address[1])

    def post(path, body):
        req = urllib.request.Request(base + path, data=json.dumps(body).encode(), method="POST",
                                     headers={"X-Worker-Secret": SECRET, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req) as r:
                return r.status
        except urllib.error.HTTPError as e:
            return e.code

    lists.add_items("groceries", ["apple 3", "pear"])
    assert post("/lists/groceries/edit", {"item": "apple 3", "text": "Apple, 3"}) == 200
    assert post("/lists/groceries/edit", {"item": "pear", "text": "apple"}) == 409
    assert post("/lists/groceries/edit", {"item": "pear", "text": "  "}) == 400
    assert post("/lists/groceries/remove", {"items": ["pear"]}) == 200
    assert lists.names("groceries") == ["apple"]
    server.shutdown()
    server.server_close()
