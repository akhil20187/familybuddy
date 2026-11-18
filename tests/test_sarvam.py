"""Automatic checks for the Sarvam translator.

The rest of the program speaks one "house" format (the one Claude uses).
sarvam_model.py turns that into Sarvam's format on the way out, and turns
Sarvam's reply back on the way in. These checks use a pretend Sarvam.
"""

from types import SimpleNamespace

import agent
import model
import sarvam_model
from tests.test_agent import text, tool_calls


def sarvam_reply(words=None, calls=(), finish="stop", sent=0, cached=0, working_out=None):
    """A reply shaped the way Sarvam sends one. `working_out` is the model's private thinking."""
    tool_requests = [
        SimpleNamespace(id="call_" + str(i), function=SimpleNamespace(name=name, arguments=arguments))
        for i, (name, arguments) in enumerate(calls)
    ]
    message = SimpleNamespace(content=words, tool_calls=tool_requests or None, reasoning_content=working_out)
    usage = SimpleNamespace(prompt_tokens=sent, prompt_tokens_details=SimpleNamespace(cached_tokens=cached))
    return SimpleNamespace(choices=[SimpleNamespace(message=message, finish_reason=finish)], usage=usage)


def pretend_sarvam(monkeypatch, replies):
    """Swap the real Sarvam for one that gives prepared replies. Returns what it was sent."""
    sent = []
    replies = list(replies)

    def completions(**request):
        sent.append(request)
        return replies.pop(0)

    monkeypatch.setattr(sarvam_model, "connect", lambda: SimpleNamespace(chat=SimpleNamespace(completions_v2=completions)))
    return sent


# --- on the way out ---

def test_tools_are_rewritten_in_sarvams_format(monkeypatch):
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("Hi.")])
    ours = [{"name": "add_items", "description": "Add things.", "input_schema": {"type": "object", "properties": {}}}]
    sarvam_model.ask([{"role": "user", "content": "hello"}], tools=ours)
    assert sent[0]["tools"] == [{"type": "function", "function": {
        "name": "add_items", "description": "Add things.", "parameters": {"type": "object", "properties": {}}}}]


def test_web_search_is_left_out_because_only_claude_has_it(monkeypatch):
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("Hi.")])
    sarvam_model.ask([{"role": "user", "content": "hello"}], tools=[{"type": "web_search_20260209", "name": "web_search"}])
    assert "tools" not in sent[0]
    assert "Web search is not available" in sent[0]["messages"][0]["content"]


def test_the_standing_instructions_go_first(monkeypatch):
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("Hi.")])
    sarvam_model.ask([{"role": "user", "content": "hello"}])
    first = sent[0]["messages"][0]
    assert first["role"] == "system"
    assert first["content"].startswith(model.SYSTEM_PROMPT)
    assert sent[0]["messages"][1] == {"role": "user", "content": "hello"}


def test_a_whole_tool_round_is_translated(monkeypatch):
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("Added.")])
    asked = tool_calls(("add_items", {"list": "groceries"}))
    messages = [
        {"role": "user", "content": "we need milk"},
        {"role": "system", "content": "It is now Monday."},
        {"role": "assistant", "content": asked.content},
        {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "call_0", "content": "Added milk."}]},
    ]
    sarvam_model.ask(messages)
    assert sent[0]["messages"][1:] == [
        {"role": "user", "content": "we need milk"},
        {"role": "system", "content": "It is now Monday."},
        {"role": "assistant", "content": "", "tool_calls": [
            {"id": "call_0", "type": "function", "function": {"name": "add_items", "arguments": '{"list": "groceries"}'}}]},
        {"role": "tool", "tool_call_id": "call_0", "content": "Added milk."},
    ]


def test_claudes_working_out_is_not_sent_to_sarvam(monkeypatch):
    """If a chat started on Claude, its private thinking pieces are skipped."""
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("Hi.")])
    said = [SimpleNamespace(type="thinking", thinking="hmm"), SimpleNamespace(type="text", text="Hello Asha.")]
    sarvam_model.ask([{"role": "user", "content": "hi"}, {"role": "assistant", "content": said},
                      {"role": "user", "content": "again"}])
    assert sent[0]["messages"][2] == {"role": "assistant", "content": "Hello Asha."}


def test_gemma_4_is_used_unless_another_model_is_chosen(monkeypatch):
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("Hi."), sarvam_reply("Hi.")])
    monkeypatch.delenv("SARVAM_MODEL", raising=False)
    sarvam_model.ask([{"role": "user", "content": "hello"}])
    assert sent[0]["model"] == "gemma4"
    monkeypatch.setenv("SARVAM_MODEL", "sarvam-105b")
    sarvam_model.ask([{"role": "user", "content": "hello"}])
    assert sent[1]["model"] == "sarvam-105b"


# --- thinking before answering ---

def test_thinking_is_asked_for_at_the_chosen_level(monkeypatch):
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("Hi.")])
    monkeypatch.setenv("SARVAM_REASONING", "high")
    sarvam_model.ask([{"role": "user", "content": "hello"}])
    assert sent[0]["reasoning_effort"] == "high"


def test_thinking_is_not_asked_for_when_switched_off(monkeypatch):
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("Hi."), sarvam_reply("Hi.")])
    monkeypatch.setenv("SARVAM_REASONING", "off")
    sarvam_model.ask([{"role": "user", "content": "hello"}])
    assert "reasoning_effort" not in sent[0]
    # A word we do not know counts as off, the safe choice.
    monkeypatch.setenv("SARVAM_REASONING", "lots")
    sarvam_model.ask([{"role": "user", "content": "hello"}])
    assert "reasoning_effort" not in sent[1]


def test_thinking_is_on_unless_the_setting_says_otherwise(monkeypatch):
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("Hi.")])
    monkeypatch.delenv("SARVAM_REASONING", raising=False)
    sarvam_model.ask([{"role": "user", "content": "hello"}])
    assert sent[0]["reasoning_effort"] == sarvam_model.DEFAULT_REASONING == "low"


def test_thinking_is_not_asked_for_right_after_a_tool_result(monkeypatch):
    """Sarvam mixes the working-out into the answer there, so we must not ask for it."""
    sent = pretend_sarvam(monkeypatch, [
        sarvam_reply(calls=[("show_lists", "{}")], finish="tool_calls", working_out="I should look at the lists."),
        sarvam_reply("You have no lists yet."),
    ])
    monkeypatch.setenv("SARVAM_REASONING", "high")
    agent.reply([{"role": "user", "content": "what lists do we have?"}], ask=sarvam_model.ask)
    assert sent[0]["reasoning_effort"] == "high"
    assert sent[1]["messages"][-1]["role"] == "tool"
    assert "reasoning_effort" not in sent[1]


def picture_result(call_id="call_0"):
    """A tool result that holds words and a picture, as the browser's 'see' step gives."""
    return {"type": "tool_result", "tool_use_id": call_id, "content": [
        {"type": "text", "text": "The page, with numbers."},
        {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": "QUJD"}},
    ]}


def test_a_picture_from_a_tool_is_sent_in_a_message_of_its_own(monkeypatch):
    # Tried with Sarvam: a picture inside the tool's own message made Gemma print its
    # working-out. A picture in a message of ours straight after worked.
    asked = SimpleNamespace(type="tool_use", id="call_0", name="browser", input={"action": "see"})
    rewritten = sarvam_model.messages_for_sarvam([
        {"role": "user", "content": "Asha: look at the page"},
        {"role": "assistant", "content": [asked]},
        {"role": "user", "content": [picture_result()]},
    ])
    assert rewritten[-2] == {"role": "tool", "tool_call_id": "call_0", "content": "The page, with numbers."}
    assert rewritten[-1]["role"] == "user"
    kinds = [piece["type"] for piece in rewritten[-1]["content"]]
    assert kinds == ["text", "image_url"]
    assert rewritten[-1]["content"][1]["image_url"]["url"] == "data:image/jpeg;base64,QUJD"
    # The model must not take the picture message for something the person said.
    assert "not a message from the person" in rewritten[-1]["content"][0]["text"]


def test_every_tool_answer_comes_before_any_picture(monkeypatch):
    # Sarvam's format wants all the answers to one batch of tool calls together.
    calls = [SimpleNamespace(type="tool_use", id="call_" + str(n), name="browser", input={}) for n in range(2)]
    rewritten = sarvam_model.messages_for_sarvam([
        {"role": "user", "content": "Asha: look"},
        {"role": "assistant", "content": calls},
        {"role": "user", "content": [picture_result("call_0"),
                                     {"type": "tool_result", "tool_use_id": "call_1", "content": "Done."}]},
    ])
    assert [message["role"] for message in rewritten[-3:]] == ["tool", "tool", "user"]


def test_thinking_is_not_asked_for_right_after_a_picture_either(monkeypatch):
    sent = pretend_sarvam(monkeypatch, [sarvam_reply("I see a sign-in page.")])
    monkeypatch.setenv("SARVAM_REASONING", "high")
    asked = SimpleNamespace(type="tool_use", id="call_0", name="browser", input={"action": "see"})
    sarvam_model.ask([
        {"role": "user", "content": "Asha: look at the page"},
        {"role": "assistant", "content": [asked]},
        {"role": "user", "content": [picture_result()]},
    ])
    assert "reasoning_effort" not in sent[0]


def test_the_working_out_is_never_part_of_the_reply(monkeypatch):
    pretend_sarvam(monkeypatch, [sarvam_reply("Hello Asha.", working_out="The user is saying hello. I should greet her.")])
    monkeypatch.setenv("SARVAM_REASONING", "high")
    messages = [{"role": "user", "content": "Asha: hello"}]
    assert agent.reply(messages, ask=sarvam_model.ask) == "Hello Asha."
    assert "The user is saying" not in str(messages)


# --- on the way back ---

def test_a_plain_reply_comes_back_in_the_house_format(monkeypatch):
    pretend_sarvam(monkeypatch, [sarvam_reply("Hello there.")])
    response = sarvam_model.ask([{"role": "user", "content": "hello"}])
    assert response.stop_reason == "end_turn"
    assert [(b.type, b.text) for b in response.content] == [("text", "Hello there.")]


def test_a_tool_request_comes_back_in_the_house_format(monkeypatch):
    pretend_sarvam(monkeypatch, [sarvam_reply(calls=[("add_items", '{"list": "groceries"}')], finish="tool_calls")])
    response = sarvam_model.ask([{"role": "user", "content": "milk"}])
    assert response.stop_reason == "tool_use"
    block = response.content[0]
    assert (block.type, block.id, block.name, block.input) == ("tool_use", "call_0", "add_items", {"list": "groceries"})


def test_garbled_tool_details_do_not_crash(monkeypatch):
    pretend_sarvam(monkeypatch, [sarvam_reply(calls=[("add_items", "{not valid")], finish="tool_calls")])
    response = sarvam_model.ask([{"role": "user", "content": "milk"}])
    assert response.content[0].input == {}


def test_a_cut_off_reply_is_reported_as_cut_off(monkeypatch):
    pretend_sarvam(monkeypatch, [sarvam_reply("Once upon a", finish="length")])
    assert sarvam_model.ask([{"role": "user", "content": "story"}]).stop_reason == "max_tokens"


def test_sizes_are_reported_the_same_way_as_for_claude(monkeypatch):
    pretend_sarvam(monkeypatch, [sarvam_reply("Hi.", sent=500, cached=400)])
    response = sarvam_model.ask([{"role": "user", "content": "hello"}])
    assert model.prompt_size(response) == {"sent": 500, "from_cache": 400}


# --- the whole loop, and the switch ---

def test_the_agent_loop_runs_on_sarvam_unchanged(tmp_list, monkeypatch):
    sent = pretend_sarvam(monkeypatch, [
        sarvam_reply(calls=[("add_items", '{"list": "groceries", "items": [{"name": "milk"}]}')], finish="tool_calls"),
        sarvam_reply("Added milk."),
    ])
    answer = agent.reply([{"role": "user", "content": "we need milk"}], ask=sarvam_model.ask)
    assert answer == "Added milk."
    assert "milk" in open(tmp_list).read()
    # Second time round, Sarvam was shown its own request and the tool's result.
    assert [m["role"] for m in sent[1]["messages"]] == ["system", "user", "system", "assistant", "tool"]


def test_one_setting_switches_the_whole_program_to_sarvam(monkeypatch):
    pretend_sarvam(monkeypatch, [sarvam_reply("Hello from Sarvam.")])
    monkeypatch.setenv("MODEL_PROVIDER", "sarvam")
    response = model.ask_model([{"role": "user", "content": "hello"}])
    assert response.content[0].text == "Hello from Sarvam."
