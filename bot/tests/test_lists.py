import pytest
"""Automatic checks for the family lists. These never call the model, so they are free."""

import json

import lists
import tools


def test_add_then_show(tmp_list):
    lists.add_items("Groceries", [{"name": "Milk"}, {"name": " eggs "}])
    assert lists.names("groceries") == ["milk", "eggs"]


def test_any_list_name_works_and_lists_stay_separate(tmp_list):
    lists.add_items("groceries", [{"name": "milk"}])
    lists.add_items("repairs", [{"name": "fix kitchen tap"}])
    assert lists.names("groceries") == ["milk"]
    assert lists.names("repairs") == ["fix kitchen tap"]
    assert lists.show_lists() == "Lists: groceries (1 item), repairs (1 item)."


def test_same_item_twice_is_stored_once(tmp_list):
    lists.add_items("groceries", [{"name": "milk"}])
    lists.add_items("groceries", [{"name": "MILK "}])
    assert lists.names("groceries") == ["milk"]


def test_each_list_can_have_its_own_fields(tmp_list):
    lists.add_items("bills", [{"name": "electricity bill", "due": "2026-11-20", "fields": {"Amount": "Rs 2300"}}])
    lists.add_items("contacts", [{"name": "ramesh plumber", "fields": {"phone": "98450 12345", "area": "Koramangala"}}])
    lists.add_items("groceries", [{"name": "eggs", "fields": {"quantity": "10"}}])

    assert lists.items("bills") == [
        {"name": "electricity bill", "due": "2026-11-20", "fields": {"amount": "Rs 2300"}}
    ]
    assert lists.show_list("bills") == (
        "bills: electricity bill (amount: Rs 2300, due 2026-11-20). Fields used on this list: amount."
    )
    assert lists.show_list("contacts") == (
        "contacts: ramesh plumber (phone: 98450 12345, area: Koramangala). "
        "Fields used on this list: phone, area."
    )
    assert lists.show_lists() == (
        "Lists: bills (1 item; fields: amount), contacts (1 item; fields: phone, area), "
        "groceries (1 item; fields: quantity)."
    )


def test_an_item_with_no_fields_and_no_date_is_fine(tmp_list):
    lists.add_items("repairs", [{"name": "paint the gate"}])
    assert lists.items("repairs") == [{"name": "paint the gate", "due": None, "fields": {}}]
    assert lists.show_list("repairs") == "repairs: paint the gate."


def test_adding_fields_later_updates_the_item_and_keeps_the_old_ones(tmp_list):
    lists.add_items("groceries", [{"name": "eggs"}])
    result = lists.add_items("groceries", [{"name": "eggs", "fields": {"quantity": "10"}}])
    assert "Updated: eggs (quantity: 10)" in result
    lists.add_items("groceries", [{"name": "eggs", "fields": {"brand": "farm fresh"}}])
    assert lists.items("groceries") == [
        {"name": "eggs", "due": None, "fields": {"quantity": "10", "brand": "farm fresh"}}
    ]


def test_a_new_field_name_on_an_existing_list_is_pointed_out(tmp_list):
    lists.add_items("contacts", [{"name": "ramesh plumber", "fields": {"phone": "98450 12345"}}])
    result = lists.add_items("contacts", [{"name": "suresh electrician", "fields": {"mobile": "99000 11111"}}])
    assert "New field on this list: mobile. Fields already in use: phone." in result


def test_remove_works_by_name_and_an_emptied_list_disappears(tmp_list):
    lists.add_items("contacts", [{"name": "Ramesh plumber", "fields": {"phone": "98450 00000"}}])
    assert "Removed from contacts: ramesh plumber" in lists.remove_items("contacts", ["Ramesh Plumber"])
    assert lists.show_lists() == "There are no lists yet."


def test_remove_missing_item_does_not_crash(tmp_list):
    lists.add_items("groceries", [{"name": "milk"}])
    assert "Not on the list: bread" in lists.remove_items("groceries", ["bread"])


def test_asking_for_a_list_that_does_not_exist(tmp_list):
    lists.add_items("groceries", [{"name": "milk"}])
    assert lists.show_list("holidays") == "There is no list called holidays. Lists: groceries (1 item)."


def test_lists_saved_in_the_one_detail_style_are_carried_over(tmp_list):
    tmp_list.write_text(json.dumps({
        "groceries": [{"name": "tomatoes", "detail": "1 kg", "due": None}],
        "bills": [{"name": "electricity bill", "detail": "Rs 2300", "due": "2026-11-20"}],
    }))
    assert lists.items("groceries") == [{"name": "tomatoes", "due": None, "fields": {"quantity": "1 kg"}}]
    assert lists.items("bills") == [
        {"name": "electricity bill", "due": "2026-11-20", "fields": {"note": "Rs 2300"}}
    ]


def test_old_grocery_file_is_carried_over(tmp_list, old_grocery_file):
    old_grocery_file.write_text(json.dumps([{"name": "tomatoes", "quantity": "1 kg"}, "eggs (10)", "eggs"]))
    assert lists.items("groceries") == [
        {"name": "tomatoes", "due": None, "fields": {"quantity": "1 kg"}},
        {"name": "eggs", "due": None, "fields": {"quantity": "10"}},
    ]


def test_lists_survive_restart(tmp_list):
    lists.add_items("groceries", [{"name": "rice"}])
    assert "rice" in lists.show_list("groceries")  # reads from the file again


def test_damaged_file_is_refused_not_treated_as_empty(tmp_list):
    # A damaged file used to count as "no lists", so the next save wiped them all.
    import store
    tmp_list.write_text("not json{")
    with pytest.raises(store.DamagedFile):
        lists.show_lists()
    assert tmp_list.read_text() == "not json{"


def test_unknown_tool_returns_error():
    assert tools.run_tool("fly", {}).startswith("Error")


def test_note_is_not_advertised_as_a_label_to_reuse(tmp_list):
    # "note" is the catch-all for leftovers. If we listed it as a field the list
    # uses, the model would copy it and put every fact into one note.
    lists.add_items("contacts", [{"name": "ramesh plumber", "fields": {"note": "9874673782"}}])
    assert lists.show_list("contacts") == "contacts: ramesh plumber (note: 9874673782)."
    assert lists.show_lists() == "Lists: contacts (1 item)."
    result = lists.add_items("contacts", [{"name": "suresh electrician", "fields": {"phone": "99000 11111"}}])
    assert "New field" not in result


def test_items_sent_as_json_text_are_read_as_a_list(tmp_list):
    """A small model sometimes sends the list as text. It must not become one item per letter."""
    import tools
    tools.run_tool("add_items", {"list": "repairs", "items": '[{"name": "cupboard", "fields": {"note": "door hinge"}}]'},
                   {"chat_id": "app:u1", "sender": "Asha"})
    assert lists.names("repairs") == ["cupboard"]
    assert lists.items("repairs")[0]["fields"] == {"note": "door hinge"}


def test_a_single_name_sent_as_text_is_one_item(tmp_list):
    import tools
    tools.run_tool("add_items", {"list": "groceries", "items": "bread"}, {"chat_id": "app:u1", "sender": "Asha"})
    assert lists.names("groceries") == ["bread"]


def test_removing_with_json_text_works_too(tmp_list):
    import tools
    lists.add_items("groceries", ["milk", "eggs"])
    tools.run_tool("remove_items", {"list": "groceries", "items": '["milk"]'}, {})
    assert lists.names("groceries") == ["eggs"]
