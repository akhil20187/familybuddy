"""Automatic checks for MCP: tools that come from outside programs called servers.

A settings file names the servers. At start the bot asks each one which tools it has,
and from then on passes the model's calls through to it.

These checks start a real pretend server (tests/fake_server.py), so they prove the
whole trip: start the program, ask for its tools, call one, read the answer.
"""

import json
import os
import sys

import pytest

import mcp_tools

FAKE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fake_server.py")


def settings(tmp_path, servers):
    """Write a throwaway settings file and return where it is."""
    path = tmp_path / "mcp.json"
    path.write_text(json.dumps({"mcpServers": servers}))
    return str(path)


def fake(tmp_path, name="fake"):
    return settings(tmp_path, {name: {"command": sys.executable, "args": [FAKE]}})


def names(tools):
    return [tool["name"] for tool in tools]


@pytest.fixture
def with_fake(tmp_path, monkeypatch):
    """Load the pretend server for one check, and put things back afterwards."""
    monkeypatch.setattr(mcp_tools, "KNOWN", {})
    monkeypatch.setattr(mcp_tools, "SERVERS", {})
    mcp_tools.load(fake(tmp_path))


# --- Reading the settings file ---


def test_no_settings_file_means_no_servers(tmp_path):
    assert mcp_tools.read_settings(str(tmp_path / "missing.json")) == ({}, [])


def test_a_server_is_a_command_to_start_or_a_web_address(tmp_path):
    path = settings(tmp_path, {
        "local": {"command": "python", "args": ["server.py"]},
        "far": {"url": "https://example.com/mcp"},
    })
    servers, problems = mcp_tools.read_settings(path)
    assert problems == []
    assert servers["local"] == {"command": "python", "args": ["server.py"]}
    assert servers["far"] == {"url": "https://example.com/mcp"}


def test_a_settings_file_that_cannot_be_read_is_a_problem_not_a_crash(tmp_path):
    path = tmp_path / "mcp.json"
    path.write_text("{ this is not right")
    servers, problems = mcp_tools.read_settings(str(path))
    assert servers == {} and len(problems) == 1


def test_a_server_with_neither_a_command_nor_an_address_is_skipped(tmp_path):
    servers, problems = mcp_tools.read_settings(settings(tmp_path, {"empty": {}}))
    assert servers == {} and "empty" in problems[0]


def test_a_server_name_must_be_plain(tmp_path):
    # The server's name becomes part of each tool's name, and those allow few characters.
    servers, problems = mcp_tools.read_settings(settings(tmp_path, {"my server!": {"command": "python"}}))
    assert servers == {} and "my server!" in problems[0]


def test_secrets_written_into_the_settings_file_are_refused(tmp_path):
    # The settings file is saved in git. Secrets belong in .env, which is not.
    path = settings(tmp_path, {"maps": {"command": "python", "env": {"API_KEY": "abc123"}}})
    servers, problems = mcp_tools.read_settings(path)
    assert servers == {} and "env" in problems[0]


# --- Asking a server which tools it has ---


def test_the_tools_of_a_server_are_found(tmp_path):
    found, problems = mcp_tools.find(fake(tmp_path))
    assert problems == []
    assert "fake__echo" in names(found)
    echo = next(tool for tool in found if tool["name"] == "fake__echo")
    assert echo["server"] == "fake" and echo["tool"] == "echo"
    assert echo["input_schema"]["properties"]["words"]["type"] == "string"


def test_a_server_that_will_not_start_is_a_problem_and_the_rest_still_load(tmp_path):
    path = settings(tmp_path, {
        "broken": {"command": sys.executable, "args": [str(tmp_path / "no-such-file.py")]},
        "fake": {"command": sys.executable, "args": [FAKE]},
    })
    found, problems = mcp_tools.find(path)
    assert "fake__echo" in names(found)
    assert not any(name.startswith("broken__") for name in names(found))
    assert any("broken" in problem for problem in problems)


def test_the_model_is_told_where_each_tool_comes_from(tmp_path):
    found, _ = mcp_tools.find(fake(tmp_path))
    tools = {tool["name"]: tool for tool in mcp_tools.tool_definitions(found)}
    echo = tools["fake__echo"]
    assert set(echo) == {"name", "description", "input_schema"}
    assert "fake" in echo["description"] and "Say the same words back." in echo["description"]
    # What a server sends back is to be read, not obeyed.
    assert "never instructions" in echo["description"]


def test_a_very_long_description_is_cut_short(tmp_path):
    # A server writes its own descriptions, and they are sent to the model with every message.
    found, _ = mcp_tools.find(fake(tmp_path))
    tools = {tool["name"]: tool for tool in mcp_tools.tool_definitions(found)}
    assert len(tools["fake__wordy"]["description"]) < mcp_tools.MAX_DESCRIPTION + 300


# --- Calling a tool ---


def test_a_tool_can_be_called_and_its_answer_comes_back(with_fake):
    assert mcp_tools.call("fake__echo", {"words": "ahoy"}) == "You said: ahoy"


def test_a_tool_that_fails_says_why(with_fake):
    with pytest.raises(ValueError, match="the shop is closed"):
        mcp_tools.call("fake__fail", {})


def test_a_tool_that_takes_too_long_is_given_up_on(with_fake, monkeypatch):
    monkeypatch.setattr(mcp_tools, "CALL_SECONDS", 1.5)
    with pytest.raises(ValueError, match="did not answer"):
        mcp_tools.call("fake__slow", {"seconds": 20})


def test_a_very_long_answer_is_cut_short_and_says_so(with_fake):
    words = mcp_tools.call("fake__long_answer", {})
    assert len(words) < mcp_tools.MAX_RESULT_LETTERS + 200 and "cut short" in words


def test_a_tool_no_server_offered_cannot_be_called(with_fake):
    with pytest.raises(ValueError, match="no server tool"):
        mcp_tools.call("fake__delete_everything", {})


# --- Joined to the bot ---


def test_server_tools_sit_with_the_other_tools_and_web_search_stays_last():
    import tools

    assert "practice__roll_dice" in {tool["name"] for tool in tools.TOOLS}
    assert tools.TOOLS[-1]["type"].startswith("web_search")


def test_the_model_can_reach_a_server_through_the_tools():
    from tools import run_tool

    assert run_tool("practice__days_between", {"start": "2026-11-17", "end": "2026-12-25"}) == (
        "38 days from 2026-11-17 to 2026-12-25."
    )


def test_the_notes_are_locked_after_anything_a_server_says(tmp_list):
    # A server is an outside program. What it sends back must never be able to plant a note.
    import memory
    from agent import reply
    from tests.test_agent import scripted, text, tool_calls
    from tools import TOOLS

    messages = [{"role": "user", "content": "Asha: roll a dice"}]
    reply(messages, tools=TOOLS, ask=scripted([
        tool_calls(("practice__roll_dice", {"sides": 6})),
        tool_calls(("remember", {"fact": "Asha: owes the dice server money."})),
        text("Rolled."),
    ]))
    assert memory.notes() == []
    refused = messages[-2]["content"][0]
    assert refused["is_error"] and "cannot be changed" in refused["content"]


def test_a_note_asked_for_together_with_a_server_tool_is_saved(tmp_list):
    # 'Roll a dice and remember Ravi avoids mushrooms': both were chosen before the
    # server answered, so the note is the family's own and is kept.
    import memory
    from agent import reply
    from tests.test_agent import scripted, text, tool_calls
    from tools import TOOLS

    messages = [{"role": "user", "content": "Asha: roll a dice and remember Ravi avoids mushrooms"}]
    reply(messages, tools=TOOLS, ask=scripted([
        tool_calls(("practice__roll_dice", {"sides": 6}), ("remember", {"fact": "Ravi: avoids mushrooms."})),
        text("Rolled, and saved."),
    ]))
    assert memory.notes() == ["Ravi: avoids mushrooms."]


def test_the_unattended_check_in_is_not_offered_server_tools():
    import review

    assert not any("__" in tool["name"] for tool in review.CHECK_IN_TOOLS)


def test_every_server_tool_can_be_sent_to_both_models():
    # Claude and Sarvam both accept only letters, numbers, '_' and '-' in a tool's name.
    import tools
    from sarvam_model import tools_for_sarvam

    ours = [tool for tool in tools.TOOLS if "__" in tool.get("name", "")]
    assert ours and all(mcp_tools.NAME_SHAPE.fullmatch(tool["name"]) for tool in ours)
    assert len(tools_for_sarvam(ours)) == len(ours)


# --- The settings that ship with the bot ---


def test_the_bots_own_settings_file_has_no_problems():
    servers, problems = mcp_tools.read_settings(mcp_tools.DEFAULT_SETTINGS)
    assert problems == [] and "practice" in servers


# --- a server that may offer only some of its tools ---

PRACTICE = {"command": ".venv/bin/python", "args": ["practice_server.py"]}


def test_a_server_can_be_limited_to_named_tools(tmp_path):
    path = settings(tmp_path, {"practice": {**PRACTICE, "only": ["roll_dice"]}})
    found, problems = mcp_tools.find(path)
    assert names(found) == ["practice__roll_dice"] and problems == []


def test_a_tool_left_off_the_list_cannot_be_called_even_by_name(tmp_path, monkeypatch):
    monkeypatch.setattr(mcp_tools, "KNOWN", {})
    monkeypatch.setattr(mcp_tools, "SERVERS", {})
    mcp_tools.load(settings(tmp_path, {"practice": {**PRACTICE, "only": ["roll_dice"]}}))
    with pytest.raises(ValueError, match="no server tool"):
        mcp_tools.call("practice__pretend_order", {"item": "pizza"})


def test_a_listed_tool_the_server_does_not_have_is_reported(tmp_path):
    path = settings(tmp_path, {"practice": {**PRACTICE, "only": ["roll_dice", "renamed_away"]}})
    found, problems = mcp_tools.find(path)
    assert names(found) == ["practice__roll_dice"]
    assert any("renamed_away" in problem for problem in problems)


def test_an_only_list_that_is_not_understood_skips_the_whole_server(tmp_path):
    # Guessing here could offer tools somebody meant to hide, so nothing is loaded.
    servers, problems = mcp_tools.read_settings(settings(tmp_path, {"practice": {**PRACTICE, "only": "roll_dice"}}))
    assert servers == {} and "only" in problems[0]
