"""Automatic checks for the nudge: a reply that only promises to do something is not sent.

A small model sometimes writes "Let me add this to your cart!" as its whole answer and
never asks for the tool. The family then waits for work that is not happening. The program
catches such a reply once, and tells the model to do the step now.
"""

import agent
from tests.test_agent import scripted, text, tool_calls


def asked(words="add milk"):
    return [{"role": "user", "content": "Asha: " + words}]


def test_a_reply_that_only_promises_is_held_back_and_the_step_is_done(tmp_list):
    import lists
    fake = scripted([
        text("Got it! Let me add milk to your list! 🛒"),
        tool_calls(("add_items", {"items": ["milk"]})),
        text("Milk is on the list."),
    ])
    stats = {}
    assert agent.reply(asked(), ask=fake, stats=stats) == "Milk is on the list."
    assert stats["rounds"] == 3
    assert "milk" in lists.show_list("groceries")


def test_the_model_is_told_by_the_program_not_by_the_person(tmp_list):
    fake = scripted([text("I'll search for coriander now."), text("Here it is.")])
    messages = asked("add coriander")
    agent.reply(messages, ask=fake)
    note = messages[-2]["content"]
    assert note.startswith("(A note from the program, not from the person.")
    assert "was not sent" in note


def test_an_ordinary_reply_is_sent_straight_away(tmp_list):
    stats = {}
    fake = scripted([text("Your list has milk and eggs.")])
    assert agent.reply(asked("what is on the list"), ask=fake, stats=stats) == "Your list has milk and eggs."
    assert stats["rounds"] == 1


def test_let_me_know_is_not_a_promise(tmp_list):
    stats = {}
    fake = scripted([text("There are two sizes, 500 ml and 1 litre. Let me know which one you want!")])
    agent.reply(asked(), ask=fake, stats=stats)
    assert stats["rounds"] == 1


def test_a_promise_followed_by_the_answer_itself_is_not_held_back(tmp_list):
    # "Let me show you" at the top, and then it really does show them. Only the end counts.
    stats = {}
    words = "Let me show you the options.\n" + "\n".join(
        "Option " + str(n) + ": a pack of something, with a price and a size" for n in range(1, 8))
    agent.reply(asked(), ask=scripted([text(words + "\nWhich one would you like?")]), stats=stats)
    assert stats["rounds"] == 1


def test_the_nudge_happens_only_once_per_message(tmp_list):
    stats = {}
    fake = scripted([text("Let me add that to the cart!"), text("Okay, I will add it now.")])
    assert agent.reply(asked(), ask=fake, stats=stats) == "Okay, I will add it now."
    assert stats["rounds"] == 2


def test_promises_are_spotted_in_a_few_wordings():
    for words in ("Let me search the catalog.", "I'll add both items to the cart!", "I will check that now",
                  "I'm going to look that up.", "Let me just fetch your cart 🛒", "I’ll find it for you."):
        assert agent.only_promises(words), words
    for words in ("Done! Milk is in the cart.", "Let me know if you want more.", "I'll be here if you need me.",
                  "I will remind you at 19:00.", ""):
        assert not agent.only_promises(words), words
