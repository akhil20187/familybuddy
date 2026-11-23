"""Automatic checks for the local model's translator.

local_model.py turns our "house" format into Ollama's on the way out, and Ollama's reply
back on the way in. These checks use a pretend Ollama, so no model has to be running.
"""

import pytest

import agent
import local_model
import model


def pretend_ollama(monkeypatch, replies):
    """Swap the real Ollama for one that gives prepared replies. Returns what it was sent."""
    sent = []
    replies = list(replies)

    def send(request):
        sent.append(request)
        return replies.pop(0)

    monkeypatch.setattr(local_model, "send", send)
    # No real Ollama is asked whether the model can see. A check that needs a seeing one says so.
    monkeypatch.setattr(local_model, "can_see", lambda model: False)
    return sent


def said(words="", calls=(), done="stop", sent=0, thinking=None):
    """A reply shaped the way Ollama sends one."""
    message = {"role": "assistant", "content": words}
    if calls:
        message["tool_calls"] = [{"function": {"name": name, "arguments": given}} for name, given in calls]
    if thinking:
        message["thinking"] = thinking
    return {"message": message, "done_reason": done, "prompt_eval_count": sent}


TOOL = {"name": "add_items", "description": "Add things.", "input_schema": {"type": "object", "properties": {}}}


def test_the_request_names_the_model_and_asks_for_a_long_memory(monkeypatch):
    monkeypatch.delenv("LOCAL_MODEL", raising=False)
    monkeypatch.delenv("LOCAL_CONTEXT", raising=False)
    monkeypatch.setattr(local_model, "load_dotenv", lambda: None)
    sent = pretend_ollama(monkeypatch, [said("Hi.")])
    local_model.ask([{"role": "user", "content": "hello"}], tools=[TOOL])
    assert sent[0]["model"] == "lfm3" and sent[0]["stream"] is False
    assert sent[0]["options"] == {"num_ctx": local_model.DEFAULT_CONTEXT}
    assert sent[0]["tools"][0]["function"]["name"] == "add_items"
    assert sent[0]["messages"][0]["role"] == "system"


def test_another_model_and_memory_can_be_named_in_the_settings(monkeypatch):
    monkeypatch.setattr(local_model, "load_dotenv", lambda: None)
    monkeypatch.setenv("LOCAL_MODEL", "gemma3")
    monkeypatch.setenv("LOCAL_CONTEXT", "65536")
    sent = pretend_ollama(monkeypatch, [said("Hi.")])
    local_model.ask([{"role": "user", "content": "hello"}])
    assert sent[0]["model"] == "gemma3" and sent[0]["options"]["num_ctx"] == 65536


def test_the_model_is_told_not_to_think_unless_the_settings_say_so(monkeypatch):
    """Thinking made Qwen 3.5 take minutes over one short question, so it is off by default."""
    monkeypatch.setattr(local_model, "load_dotenv", lambda: None)
    sent = pretend_ollama(monkeypatch, [said("Hi."), said("Hi."), said("Hi.")])
    monkeypatch.delenv("LOCAL_THINK", raising=False)
    local_model.ask([{"role": "user", "content": "hello"}])
    assert sent[0]["think"] is False
    monkeypatch.setenv("LOCAL_THINK", "on")
    local_model.ask([{"role": "user", "content": "hello"}])
    assert sent[1]["think"] is True
    # A word we do not know counts as off, the quick choice.
    monkeypatch.setenv("LOCAL_THINK", "maybe")
    local_model.ask([{"role": "user", "content": "hello"}])
    assert sent[2]["think"] is False


def test_a_tool_request_and_its_answer_go_out_in_ollamas_shape():
    conversation = [
        {"role": "user", "content": "add milk"},
        {"role": "assistant", "content": [
            {"type": "tool_use", "id": "t1", "name": "add_items", "input": {"items": ["milk"]}}]},
        {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t1", "content": "Added milk."}]},
    ]
    rewritten = local_model.messages_for_ollama(conversation)
    request = rewritten[2]["tool_calls"][0]["function"]
    # What the tool was given goes as a thing, not as text.
    assert request == {"name": "add_items", "arguments": {"items": ["milk"]}}
    assert rewritten[3]["role"] == "tool" and rewritten[3]["tool_name"] == "add_items"
    assert rewritten[3]["content"] == "Added milk."


def test_a_picture_is_left_out_and_the_model_is_told():
    photo = {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": "AAAA"}}
    rewritten = local_model.messages_for_ollama([
        {"role": "user", "content": [{"type": "text", "text": "what is this?"}, photo]}])
    last = rewritten[-1]["content"]
    assert isinstance(last, str) and "what is this?" in last and "left out" in last
    assert "AAAA" not in str(rewritten)


def test_a_model_that_can_see_is_given_the_picture():
    photo = {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": "AAAA"}}
    rewritten = local_model.messages_for_ollama([
        {"role": "user", "content": [{"type": "text", "text": "what is this?"}, photo]}], sees=True)
    assert rewritten[-1]["images"] == ["AAAA"]
    assert rewritten[-1]["content"] == "what is this?"


def test_ollama_is_asked_once_whether_a_model_can_see(monkeypatch):
    asked = []

    class Answer:
        def json(self):
            return {"capabilities": ["completion", "vision", "tools"]}

    def post(address, json=None, timeout=None):
        asked.append((address, json))
        return Answer()

    monkeypatch.setattr(local_model, "SEES", {})
    monkeypatch.setattr(local_model.requests, "post", post)
    assert local_model.can_see("gemma4:e4b") and local_model.can_see("gemma4:e4b")
    assert asked == [(local_model.DETAILS_ADDRESS, {"model": "gemma4:e4b"})]


def test_a_model_ollama_cannot_tell_us_about_is_taken_as_not_seeing(monkeypatch):
    def nobody_home(*args, **how):
        raise local_model.requests.ConnectionError("refused")

    monkeypatch.setattr(local_model, "SEES", {})
    monkeypatch.setattr(local_model.requests, "post", nobody_home)
    assert local_model.can_see("lfm3") is False


def test_a_tool_request_comes_back_in_the_house_format(monkeypatch):
    pretend_ollama(monkeypatch, [said(calls=[("add_items", {"items": ["milk"]}), ("add_items", {"items": ["eggs"]})])])
    reply = local_model.ask([{"role": "user", "content": "add milk and eggs"}], tools=[TOOL])
    assert reply.stop_reason == "tool_use"
    first, second = reply.content
    assert first.type == "tool_use" and first.name == "add_items" and first.input == {"items": ["milk"]}
    # Each request gets its own number, even though Ollama sent none.
    assert first.id and second.id and first.id != second.id


def test_the_working_out_is_left_behind(monkeypatch):
    pretend_ollama(monkeypatch, [said("Milk is on the list.", thinking="They want milk. I should...", sent=900)])
    reply = local_model.ask([{"role": "user", "content": "hello"}])
    assert [piece.text for piece in reply.content] == ["Milk is on the list."]
    assert reply.stop_reason == "end_turn"
    assert model.prompt_size(reply) == {"sent": 900, "from_cache": 0}


def test_an_answer_cut_short_says_so(monkeypatch):
    pretend_ollama(monkeypatch, [said("Milk is", done="length")])
    assert local_model.ask([{"role": "user", "content": "hello"}]).stop_reason == "max_tokens"


def test_what_a_tool_was_given_that_makes_no_sense_becomes_empty(monkeypatch):
    pretend_ollama(monkeypatch, [said(calls=[("add_items", "not a thing {")])])
    assert local_model.ask([{"role": "user", "content": "hello"}]).content[0].input == {}


def test_ollama_not_running_is_said_plainly(monkeypatch):
    def nobody_home(*args, **how):
        raise local_model.requests.ConnectionError("refused")

    monkeypatch.setattr(local_model.requests, "post", nobody_home)
    with pytest.raises(RuntimeError, match="Ollama is not running"):
        local_model.ask([{"role": "user", "content": "hello"}])


def test_the_switch_sends_everything_to_the_local_model(monkeypatch):
    monkeypatch.setattr(model, "load_dotenv", lambda: None)
    monkeypatch.setenv("MODEL_PROVIDER", "local")
    sent = pretend_ollama(monkeypatch, [said("Hi.")])
    reply = model.ask_model([{"role": "user", "content": "hello"}])
    assert reply.content[0].text == "Hi." and len(sent) == 1


def test_the_switch_takes_ollama_as_another_word_for_local(monkeypatch):
    monkeypatch.setattr(model, "load_dotenv", lambda: None)
    monkeypatch.setenv("MODEL_PROVIDER", " Ollama ")
    sent = pretend_ollama(monkeypatch, [said("Hi.")])
    assert model.ask_model([{"role": "user", "content": "hello"}]).content[0].text == "Hi." and len(sent) == 1


def test_the_switch_refuses_a_name_it_does_not_know_instead_of_quietly_using_claude(monkeypatch):
    import claude_model

    monkeypatch.setattr(model, "load_dotenv", lambda: None)
    monkeypatch.setenv("MODEL_PROVIDER", "qwen")
    monkeypatch.setattr(claude_model, "ask", lambda *a, **k: pytest.fail("Claude was asked"))
    with pytest.raises(RuntimeError, match="qwen.*claude, sarvam or local"):
        model.ask_model([{"role": "user", "content": "hello"}])


def test_an_empty_switch_still_means_claude(monkeypatch):
    import claude_model

    monkeypatch.setattr(model, "load_dotenv", lambda: None)
    monkeypatch.setenv("MODEL_PROVIDER", "")
    monkeypatch.setattr(claude_model, "ask", lambda messages, tools=None: "from claude")
    assert model.ask_model([{"role": "user", "content": "hello"}]) == "from claude"


def test_a_whole_turn_with_a_tool_runs_on_the_local_model(tmp_list, monkeypatch):
    sent = pretend_ollama(monkeypatch, [
        said(calls=[("add_items", {"list": "groceries", "items": ["milk"]})]),
        said("Added milk to groceries."),
    ])
    reply = agent.reply([{"role": "user", "content": "Akhilesh: add milk"}], ask=local_model.ask)
    assert reply == "Added milk to groceries."
    # The second request carries the tool's answer back, named for its tool.
    assert sent[1]["messages"][-1]["role"] == "tool" and sent[1]["messages"][-1]["tool_name"] == "add_items"
