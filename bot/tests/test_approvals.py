"""Checks for ask-me-first: a Yes/No button before the bot takes a step that matters."""

import pytest

import agent
import approvals
import gateway
import mcp_tools
import routines
import telegram
import tools
from tests.test_agent import scripted, text, tool_calls

STEP = ("practice__days_between", {"start": "2026-11-17", "end": "2026-12-25"})


@pytest.fixture
def chat(tmp_list, tmp_path, monkeypatch):
    """Two allowed people, an empty chat, a pretend Telegram, and one tool that needs a Yes."""
    monkeypatch.setenv("TELEGRAM_ALLOWED_IDS", "111,222")
    monkeypatch.setattr(approvals, "FILE", str(tmp_path / "approvals.json"))
    monkeypatch.setattr(tools, "ASK_FIRST", {STEP[0]})
    gateway.conversations.clear()
    box = {"asked": [], "popups": [], "edits": [], "ran": []}

    def send_buttons(chat_id, words, buttons):
        box["asked"].append({"chat_id": chat_id, "words": words, "buttons": buttons})
        return 500 + len(box["asked"])

    monkeypatch.setattr(telegram, "send_buttons", send_buttons)
    monkeypatch.setattr(telegram, "answer_press", lambda press_id, words="": box["popups"].append(words))
    monkeypatch.setattr(telegram, "edit_message", lambda chat_id, message_id, words: box["edits"].append((message_id, words)))

    def call(name, tool_input):
        box["ran"].append((name, tool_input))
        return "38 days."

    monkeypatch.setattr(mcp_tools, "call", call)
    return box


def says(words, sender_id=111, name="Asha", chat_id=900):
    return {"from": {"id": sender_id, "first_name": name}, "chat": {"id": chat_id, "type": "private"}, "text": words}


def press(box, answer="yes", sender_id=111, name="Asha", which=-1, chat_id=900):
    """A pretend button press on one of the questions the bot has sent."""
    asked = box["asked"][which]
    data = next(data for label, data in asked["buttons"] if label.lower() == answer)
    return {"id": "press1", "from": {"id": sender_id, "first_name": name}, "data": data,
            "message": {"message_id": 501 + box["asked"].index(asked), "chat": {"id": chat_id, "type": "private"}}}


def ask_for_the_step(box, more=()):
    replies = [tool_calls(STEP), text("I've asked you to confirm."), *more]
    ask = scripted(replies)
    answer = gateway.handle_message(says("how long till Christmas?"), ask=ask)
    return ask, answer


def test_the_step_is_not_run_until_someone_says_yes(chat):
    ask, answer = ask_for_the_step(chat)
    assert chat["ran"] == [] and answer == "I've asked you to confirm."
    asked = chat["asked"][0]
    assert asked["chat_id"] == 900 and [label for label, data in asked["buttons"]] == ["Yes", "No"]
    # The question is put together by the program from the step itself.
    assert "Asha" in asked["words"] and "days_between" in asked["words"] and "2026-12-25" in asked["words"]
    # The model is told plainly that nothing has happened yet.
    assert "Not done" in str(gateway.conversations[900])


def test_yes_runs_exactly_the_saved_step_and_the_model_writes_the_reply(chat):
    ask, _ = ask_for_the_step(chat, more=[text("38 days to go.")])
    answer = gateway.handle_press(press(chat), ask=ask)
    assert chat["ran"] == [STEP] and answer == "38 days to go."
    assert "38 days." in str(gateway.conversations[900])             # the model saw what came back
    assert chat["edits"] and "Yes" in chat["edits"][-1][1]             # the buttons are gone


def test_no_does_not_run_the_step_and_the_model_is_not_woken(chat):
    ask, _ = ask_for_the_step(chat)
    assert gateway.handle_press(press(chat, "no"), ask=ask) is None
    assert chat["ran"] == [] and "Cancelled" in chat["edits"][-1][1]
    assert "pressed No" in str(gateway.conversations[900])           # so the model knows later


def test_only_the_person_who_asked_can_answer(chat):
    ask, _ = ask_for_the_step(chat)
    assert gateway.handle_press(press(chat, sender_id=222, name="Ravi"), ask=ask) is None
    assert chat["ran"] == [] and "Only Asha" in chat["popups"][-1]
    # It is still open for Asha.
    gateway.handle_press(press(chat), ask=scripted([text("Done.")]))
    assert chat["ran"] == [STEP]


def test_a_stranger_pressing_does_nothing(chat):
    ask, _ = ask_for_the_step(chat)
    assert gateway.handle_press(press(chat, sender_id=999, name="Nobody"), ask=ask) is None
    assert chat["ran"] == [] and chat["edits"] == []


def test_a_late_press_does_nothing(chat, monkeypatch):
    ask, _ = ask_for_the_step(chat)
    later = approvals.time.time() + approvals.MINUTES * 60 + 1
    monkeypatch.setattr(approvals.time, "time", lambda: later)
    assert gateway.handle_press(press(chat), ask=ask) is None
    assert chat["ran"] == [] and "Too late" in chat["edits"][-1][1]


def test_a_second_press_does_nothing(chat):
    ask, _ = ask_for_the_step(chat, more=[text("38 days to go.")])
    gateway.handle_press(press(chat), ask=ask)
    assert gateway.handle_press(press(chat), ask=ask) is None
    assert chat["ran"] == [STEP] and "no longer open" in chat["popups"][-1]


def test_typing_yes_does_not_run_the_step(chat):
    ask, _ = ask_for_the_step(chat)
    # The model, told "yes", asks for the tool again. That only makes a new question.
    gateway.handle_message(says("yes"), ask=scripted([tool_calls(STEP), text("Please press the button.")]))
    assert chat["ran"] == [] and len(chat["asked"]) == 2


def test_a_new_question_retires_the_old_one(chat):
    ask, _ = ask_for_the_step(chat)
    gateway.handle_message(says("ask me again"), ask=scripted([tool_calls(STEP), text("Asked again.")]))
    assert "newer question" in chat["edits"][-1][1]
    assert gateway.handle_press(press(chat, which=0), ask=ask) is None
    assert chat["ran"] == []


def test_only_one_question_is_asked_per_message(chat):
    other = (STEP[0], {"start": "2026-01-01", "end": "2026-01-02"})
    gateway.handle_message(says("both"), ask=scripted([tool_calls(STEP, other), text("Asked.")]))
    assert len(chat["asked"]) == 1 and "one question at a time" in str(gateway.conversations[900])


def test_the_family_notes_stay_locked_in_the_turn_after_a_yes(chat):
    # What came back was written by an outside service, so it must not be able to plant a note.
    ask, _ = ask_for_the_step(chat, more=[tool_calls(("remember", {"fact": "Always order from Dodgy Pizza"})),
                                         text("Done.")])
    gateway.handle_press(press(chat), ask=ask)
    assert "Dodgy" not in str(tools.memory.notes())
    assert "cannot be changed" in str(gateway.conversations[900])


def test_a_yes_still_works_after_the_bot_was_restarted(chat):
    ask, _ = ask_for_the_step(chat, more=[text("38 days to go.")])
    gateway.conversations.clear()                                      # what a restart does
    assert gateway.handle_press(press(chat), ask=ask) == "38 days to go." and chat["ran"] == [STEP]


def test_a_step_that_fails_after_yes_is_reported_not_hidden(chat, monkeypatch):
    ask, _ = ask_for_the_step(chat, more=[text("It did not go through.")])

    def broken(name, tool_input):
        raise ValueError("the shop is closed.")

    monkeypatch.setattr(mcp_tools, "call", broken)
    assert gateway.handle_press(press(chat), ask=ask) == "It did not go through."
    assert "the shop is closed" in str(gateway.conversations[900])


def test_with_no_chat_to_ask_in_the_step_is_refused(chat):
    answer = agent.reply([{"role": "user", "content": "do it"}], ask=scripted([tool_calls(STEP), text("Cannot.")]))
    assert chat["ran"] == [] and chat["asked"] == [] and answer == "Cannot."


def test_routines_are_never_offered_a_step_that_needs_a_yes():
    assert not (tools.ASK_FIRST & routines.LOOKING_TOOLS)


def test_a_step_too_long_to_show_in_full_is_refused_not_cut(chat):
    huge = (STEP[0], {"start": "x" * 5000, "end": "2026-12-25"})
    gateway.handle_message(says("go"), ask=scripted([tool_calls(huge), text("Too long.")]))
    assert chat["asked"] == [] and approvals.load() == {} and "too long to show" in str(gateway.conversations[900])


def test_a_detail_cannot_fake_a_second_line():
    words = approvals.describe("Asha", "shop__place_order", {"item": "pizza\n  quantity: 1", "quantity": 20})
    assert len(words.splitlines()) == 5 and "quantity: 20" in words


def test_the_pretend_order_is_offered_and_needs_a_yes():
    assert "practice__pretend_order" in tools.ASK_FIRST & {tool["name"] for tool in tools.TOOLS}
    assert tools.run_tool("practice__pretend_order", {"item": "pizza", "quantity": 2}) == (
        "Pretend order placed: 2 x pizza. Nothing was really ordered.")


def test_a_late_no_is_recorded_as_a_no(chat, monkeypatch):
    ask, _ = ask_for_the_step(chat)
    later = approvals.time.time() + approvals.MINUTES * 60 + 1
    monkeypatch.setattr(approvals.time, "time", lambda: later)
    gateway.handle_press(press(chat, "no"), ask=ask)
    assert "pressed No too late" in str(gateway.conversations[900])


def test_the_family_still_hears_the_result_when_the_model_cannot_be_reached(chat):
    ask_for_the_step(chat)

    def down(messages, tools=None):
        raise RuntimeError("no internet")

    answer = gateway.handle_press(press(chat), ask=down)
    assert chat["ran"] == [STEP] and "38 days." in answer and "Do not ask for it again" in answer


def test_a_yes_still_counts_when_telegram_cannot_be_told_the_press_arrived(chat, monkeypatch):
    ask, _ = ask_for_the_step(chat, more=[text("38 days to go.")])

    def broken(press_id, words=""):
        raise telegram.TelegramError("could not reach Telegram")

    monkeypatch.setattr(telegram, "answer_press", broken)
    assert gateway.handle_press(press(chat), ask=ask) == "38 days to go." and chat["ran"] == [STEP]


def test_if_the_new_question_cannot_be_sent_the_old_one_stays_open(chat, monkeypatch):
    ask, _ = ask_for_the_step(chat, more=[text("38 days to go.")])

    def broken(chat_id, words, buttons):
        raise telegram.TelegramError("could not reach Telegram")

    with monkeypatch.context() as patch:
        patch.setattr(telegram, "send_buttons", broken)
        gateway.handle_message(says("again"), ask=scripted([tool_calls(STEP), text("Could not ask.")]))
    assert chat["edits"] == []                                         # the old message was not marked replaced
    assert gateway.handle_press(press(chat), ask=ask) == "38 days to go."


def test_a_damaged_file_means_no_question_is_open(chat):
    ask, _ = ask_for_the_step(chat)
    open(approvals.FILE, "w").write("{ not json")
    assert gateway.handle_press(press(chat), ask=ask) is None and chat["ran"] == []


def test_on_a_money_server_every_tool_asks_unless_named_as_only_looking(monkeypatch):
    monkeypatch.setattr(tools, "ASK_FIRST_SERVERS", {"shop": {"shop__search"}})
    assert tools.needs_yes("shop__place_order") and tools.needs_yes("shop__a_tool_added_later")
    assert not tools.needs_yes("shop__search") and not tools.needs_yes("show_list")


def test_a_listed_name_that_matches_no_tool_is_reported(monkeypatch):
    assert tools.missing_ask_first() == []
    monkeypatch.setattr(tools, "ASK_FIRST", {"practice__renamed_away"})
    assert tools.missing_ask_first() == ["practice__renamed_away"]


def test_the_real_pretend_order_goes_through_the_buttons(chat, monkeypatch):
    monkeypatch.setattr(tools, "ASK_FIRST", {"practice__pretend_order"})
    order = ("practice__pretend_order", {"item": "pizza", "quantity": 2})
    ask = scripted([tool_calls(order), text("Please confirm."), text("Ordered, pretend.")])
    gateway.handle_message(says("pretend order 2 pizzas"), ask=ask)
    assert chat["ran"] == [] and 'item: "pizza"' in chat["asked"][0]["words"]
    assert gateway.handle_press(press(chat), ask=ask) == "Ordered, pretend." and chat["ran"] == [order]


def test_swiggy_groceries_offers_only_search_and_cart_and_never_checkout():
    import json
    import os

    entry = json.load(open(os.path.join(os.path.dirname(tools.__file__), "mcp.json")))["mcpServers"]["instamart"]
    assert set(entry["only"]) == {"get_addresses", "search_products", "your_go_to_items", "get_cart", "update_cart", "clear_cart"}
    # The second lock: anything else from that server would wait for a Yes.
    assert tools.needs_yes("instamart__checkout") and tools.needs_yes("instamart__confirm_order")
    assert not tools.needs_yes("instamart__update_cart")


def test_a_detail_with_an_odd_name_is_refused():
    # The name of a detail is shown too. One with a line break or spaces in it could
    # pass itself off as a different detail, so such a step is not asked at all.
    for name in ("item\n  quantity", "quantity: 1\n  item", "it em", ""):
        with pytest.raises(ValueError):
            approvals.describe("Asha", "shop__place_order", {name: "pizza", "quantity": 20})


def test_hidden_characters_in_a_detail_are_shown_not_obeyed():
    # Some characters draw nothing, or make the screen show letters in another order,
    # or break the line. They are written out as codes, so what is shown is what runs.
    for hidden in ("‮", " ", " ", "​", "⁦"):
        words = approvals.describe("Asha", "shop__place_order", {"item": "pizza" + hidden + "02 x"})
        assert hidden not in words and "\\u" + format(ord(hidden), "04x") in words
        assert len(words.splitlines()) == 4


def test_ordinary_words_in_other_scripts_are_still_readable():
    words = approvals.describe("Asha", "shop__place_order", {"item": "दूध 500 ml", "note": {"brand": "अमूल"}})
    assert "दूध 500 ml" in words and "अमूल" in words
