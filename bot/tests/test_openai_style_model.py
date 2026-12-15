"""Automatic checks for OpenAI, Google Gemini and OpenRouter (openai_style_model.py).

These checks use a pretend service: nothing is sent over the internet.
"""

from types import SimpleNamespace

import pytest

import agent
import ai_settings
import model
import openai_style_model


def service_reply(words=None, calls=(), finish="stop", sent=0, cached=0, signature=None):
    """A reply shaped the way these services send one (plain JSON)."""
    tool_requests = []
    for i, (name, arguments) in enumerate(calls):
        request = {"id": "call_" + str(i), "type": "function", "function": {"name": name, "arguments": arguments}}
        if signature:
            request["extra_content"] = {"google": {"thought_signature": signature}}
        tool_requests.append(request)
    message = {"role": "assistant", "content": words}
    if tool_requests:
        message["tool_calls"] = tool_requests
    return {"choices": [{"message": message, "finish_reason": finish}],
            "usage": {"prompt_tokens": sent, "prompt_tokens_details": {"cached_tokens": cached}}}


def pretend_service(monkeypatch, replies):
    """Swap the internet for prepared replies. Returns what was sent: (address, request, headers)."""
    sent = []
    replies = list(replies)

    def post(address, json=None, headers=None, timeout=None):
        sent.append((address, json, headers))
        return SimpleNamespace(status_code=200, json=lambda: replies.pop(0), text="")

    monkeypatch.setattr(openai_style_model.requests, "post", post)
    return sent


@pytest.mark.parametrize("service, key_name, address_part", [
    ("openai", "OPENAI_API_KEY", "api.openai.com"),
    ("google", "GEMINI_API_KEY", "generativelanguage.googleapis.com"),
    ("openrouter", "OPENROUTER_API_KEY", "openrouter.ai"),
])
def test_each_service_gets_its_own_address_key_and_default_model(monkeypatch, service, key_name, address_part):
    monkeypatch.setenv(key_name, "secret-" + service)
    monkeypatch.delenv(openai_style_model.SERVICES[service]["model"], raising=False)
    sent = pretend_service(monkeypatch, [service_reply("Hi.")])
    response = openai_style_model.ask(service, [{"role": "user", "content": "hello"}])
    assert response.content[0].text == "Hi."
    assert response.stop_reason == "end_turn"
    address, request, headers = sent[0]
    assert address_part in address
    assert headers["Authorization"] == "Bearer secret-" + service
    assert request["model"] == openai_style_model.SERVICES[service]["default"]
    assert request["messages"][0]["role"] == "system"


def test_a_missing_key_says_where_to_paste_it(monkeypatch):
    monkeypatch.setattr(openai_style_model, "load_dotenv", lambda: None)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="No OpenAI key"):
        openai_style_model.ask("openai", [{"role": "user", "content": "hello"}])


def test_a_refusal_from_the_service_is_explained(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    monkeypatch.setattr(openai_style_model.requests, "post",
                        lambda *a, **k: SimpleNamespace(status_code=401, text="bad key"))
    with pytest.raises(RuntimeError, match="OpenRouter would not answer .401: bad key"):
        openai_style_model.ask("openrouter", [{"role": "user", "content": "hello"}])


def test_the_agent_loop_runs_and_gemini_gets_its_signature_back(tmp_list, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    sent = pretend_service(monkeypatch, [
        service_reply(calls=[("add_items", '{"list": "groceries", "items": [{"name": "milk"}]}')],
                      finish="tool_calls", signature="sealed-note"),
        service_reply("Added milk."),
    ])
    answer = agent.reply([{"role": "user", "content": "we need milk"}],
                         ask=lambda messages, tools=None: openai_style_model.ask("google", messages, tools))
    assert answer == "Added milk."
    assert "milk" in open(tmp_list).read()
    second = sent[1][1]["messages"]
    request = next(m for m in second if m.get("tool_calls"))["tool_calls"][0]
    assert request["extra_content"] == {"google": {"thought_signature": "sealed-note"}}
    assert second[-1]["role"] == "tool"


def test_the_app_switches_buddy_to_openrouter(monkeypatch):
    for name in ("MODEL_PROVIDER", "OPENROUTER_API_KEY", "OPENROUTER_MODEL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(model, "load_dotenv", lambda: None)
    ai_settings.apply({"version": "v9", "provider": "openrouter", "key": "sk-or-1", "model": "openai/gpt-5.4-mini"})
    sent = pretend_service(monkeypatch, [service_reply("Hello from OpenRouter.")])
    response = model.ask_model([{"role": "user", "content": "hello"}])
    assert response.content[0].text == "Hello from OpenRouter."
    assert sent[0][1]["model"] == "openai/gpt-5.4-mini"
    assert sent[0][2]["Authorization"] == "Bearer sk-or-1"


@pytest.mark.parametrize("service, field", [
    ("openai", {"reasoning_effort": "high"}),
    ("google", {"reasoning_effort": "high"}),
    ("openrouter", {"reasoning": {"effort": "high"}}),
])
def test_the_thinking_level_from_the_app_reaches_each_service(monkeypatch, service, field):
    monkeypatch.setenv(openai_style_model.SERVICES[service]["key"], "k")
    monkeypatch.setenv("AI_EFFORT", "high")
    sent = pretend_service(monkeypatch, [service_reply("Hi.")])
    openai_style_model.ask(service, [{"role": "user", "content": "hello"}])
    for name, value in field.items():
        assert sent[0][1][name] == value


def test_no_thinking_level_means_the_model_decides(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "k")
    monkeypatch.delenv("AI_EFFORT", raising=False)
    monkeypatch.setattr(openai_style_model, "load_dotenv", lambda: None)
    sent = pretend_service(monkeypatch, [service_reply("Hi.")])
    openai_style_model.ask("openai", [{"role": "user", "content": "hello"}])
    assert "reasoning_effort" not in sent[0][1] and "reasoning" not in sent[0][1]


def test_the_app_sets_and_clears_the_thinking_level(monkeypatch):
    for name in ("AI_EFFORT", "SARVAM_REASONING", "MODEL_PROVIDER", "CLAUDE_MODEL"):
        monkeypatch.delenv(name, raising=False)
    import os
    ai_settings.apply({"version": "v1", "provider": "claude", "key": "sk-ant-1", "effort": "medium"})
    assert os.environ["AI_EFFORT"] == "medium"
    assert os.environ["SARVAM_REASONING"] == "high"
    ai_settings.apply({"version": "v2", "provider": "claude", "effort": ""})
    assert "AI_EFFORT" not in os.environ


def test_claude_gets_the_thinking_level(monkeypatch):
    import claude_model
    sent = []
    monkeypatch.setenv("ANTHROPIC_API_KEY", "k")
    monkeypatch.setenv("AI_EFFORT", "low")
    monkeypatch.setattr(claude_model.anthropic, "Anthropic", lambda: SimpleNamespace(
        messages=SimpleNamespace(create=lambda **request: sent.append(request) or "reply")))
    claude_model.ask([{"role": "user", "content": "hello"}])
    assert sent[0]["output_config"] == {"effort": "low"}


def test_a_refused_key_is_marked_so_the_family_is_told(monkeypatch):
    import model
    monkeypatch.setattr(openai_style_model, "load_dotenv", lambda: None)
    monkeypatch.setenv("OPENAI_API_KEY", "old-key")
    monkeypatch.setattr(openai_style_model.requests, "post",
                        lambda *a, **k: SimpleNamespace(status_code=401, text="Incorrect API key"))
    with pytest.raises(RuntimeError) as problem:
        openai_style_model.ask("openai", [{"role": "user", "content": "hi"}])
    assert model.key_refused(problem.value)
