"""Automatic checks for the loop.

These use a pretend model: a small function that hands back replies we
prepared in advance. So the checks are free and give the same result every time.
"""

from types import SimpleNamespace

import agent


def tool_calls(*calls):
    """A pretend model reply that asks for one or more tools."""
    blocks = [
        SimpleNamespace(type="tool_use", id="call_" + str(i), name=name, input=tool_input)
        for i, (name, tool_input) in enumerate(calls)
    ]
    return SimpleNamespace(stop_reason="tool_use", content=blocks)


def text(words):
    """A pretend model reply that is just a sentence."""
    return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=words)])


def scripted(replies):
    """A pretend model that gives the prepared replies one after another."""
    replies = list(replies)

    def ask(messages, tools=None):
        return replies.pop(0)

    return ask


def test_two_tool_calls_in_one_reply_both_run(tmp_list):
    fake = scripted([
        tool_calls(("add_items", {"items": ["milk"]}), ("remove_items", {"items": ["eggs"]})),
        text("Done."),
    ])
    messages = [{"role": "user", "content": "out of milk, bought the eggs"}]
    assert agent.reply(messages, ask=fake) == "Done."
    assert len(messages[2]["content"]) == 2  # both results, one message


def test_loop_gives_up_after_10_rounds(tmp_list):
    # A different list each time. The very same step repeated is caught sooner, by another rule.
    fake = scripted([tool_calls(("show_list", {"list": "list" + str(n)})) for n in range(50)])
    assert "stuck" in agent.reply([{"role": "user", "content": "hi"}], ask=fake)


def test_a_paused_turn_is_continued_not_treated_as_the_answer(tmp_list):
    # Web search can make the model pause mid-answer. We should ask again.
    paused = SimpleNamespace(stop_reason="pause_turn", content=[SimpleNamespace(type="text", text="Searching")])
    fake = scripted([paused, text("Here are three shops.")])
    messages = [{"role": "user", "content": "find vegetable shops"}]
    assert agent.reply(messages, ask=fake) == "Here are three shops."


def test_tools_are_told_which_chat_and_person_asked(tmp_list):
    # The model must not have to guess where to send a reminder. The gateway knows.
    import reminders
    fake = scripted([
        tool_calls(("set_reminder", {"text": "call Ramesh", "when": "2099-01-01 18:00"})),
        text("Done."),
    ])
    messages = [{"role": "user", "content": "Asha: remind me to call Ramesh"}]
    agent.reply(messages, ask=fake, context={"chat_id": 555, "sender": "Asha"})
    assert "call Ramesh (for Asha)" in reminders.show_reminders()


def test_a_tool_that_was_not_offered_is_refused(tmp_list):
    import lists
    lists.add_items("groceries", [{"name": "milk"}])
    only_looking = [{"name": "show_list"}]
    fake = scripted([tool_calls(("remove_items", {"list": "groceries", "items": ["milk"]})), text("Ok.")])
    messages = [{"role": "user", "content": "hi"}]
    agent.reply(messages, ask=fake, tools=only_looking)
    assert lists.names("groceries") == ["milk"]  # nothing was removed
    assert messages[3]["content"][0]["content"].startswith("Error: that tool is not available")
