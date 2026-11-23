"""Automatic checks for the picture of the phone's screen.

The real picture is taken by an outside program, adb. These checks swap it for a pretend
one, so no phone is needed. They check what we are responsible for: which phone we are
willing to take a picture of, and where the picture goes.
"""

import os
import subprocess

import pytest

import mcp_tools
import phone
import tools


@pytest.fixture
def named_phone(monkeypatch):
    """Pretend mcp.json names one virtual phone, and that adb is installed."""
    monkeypatch.setitem(mcp_tools.SERVERS, "phone", {"command": "env", "args": ["server", "--device", "emulator-1"]})
    monkeypatch.setattr(phone, "find_adb", lambda: "adb")


def pretend_adb(monkeypatch, answer=phone.PNG_START + b"rest", code=0):
    ran = []

    def run(command, **how):
        ran.append(command)
        return subprocess.CompletedProcess(command, code, stdout=answer, stderr=b"")

    monkeypatch.setattr(phone.subprocess, "run", run)
    return ran


def test_the_picture_is_taken_only_from_the_phone_named_in_the_settings(named_phone, monkeypatch, tmp_path):
    ran = pretend_adb(monkeypatch)
    phone.take_screenshot(str(tmp_path / "phone.png"))
    assert ran == [["adb", "-s", "emulator-1", "exec-out", "screencap", "-p"]]
    assert (tmp_path / "phone.png").read_bytes().startswith(phone.PNG_START)


def test_no_picture_is_taken_when_no_phone_is_named(monkeypatch, tmp_path):
    monkeypatch.setitem(mcp_tools.SERVERS, "phone", {"command": "server", "args": []})
    monkeypatch.setattr(phone, "find_adb", lambda: "adb")
    ran = pretend_adb(monkeypatch)
    with pytest.raises(ValueError, match="no phone is named"):
        phone.take_screenshot(str(tmp_path / "phone.png"))
    assert ran == []


def test_an_answer_that_is_not_a_picture_is_not_saved(named_phone, monkeypatch, tmp_path):
    pretend_adb(monkeypatch, answer=b"error: device offline", code=1)
    with pytest.raises(ValueError, match="no picture"):
        phone.take_screenshot(str(tmp_path / "phone.png"))
    assert not (tmp_path / "phone.png").exists()


def test_a_phone_that_does_not_answer_is_given_up_on(named_phone, monkeypatch, tmp_path):
    def too_slow(command, **how):
        raise subprocess.TimeoutExpired(command, how["timeout"])

    monkeypatch.setattr(phone.subprocess, "run", too_slow)
    with pytest.raises(ValueError, match="did not answer"):
        phone.take_screenshot(str(tmp_path / "phone.png"))


def test_the_picture_is_sent_to_the_chat_that_asked_and_not_kept(monkeypatch):
    photos = []
    monkeypatch.setattr(phone, "take_screenshot", lambda path: open(path, "wb").write(b"picture"))
    monkeypatch.setattr(tools.telegram, "send_photo",
                        lambda chat_id, path, caption=None: photos.append((chat_id, open(path, "rb").read(), path)))
    said = tools.run_tool("phone_screenshot", {}, {"chat_id": 4242})
    assert photos[0][0] == 4242 and photos[0][1] == b"picture"
    assert "sent" in said.lower()
    assert not os.path.exists(photos[0][2])


def test_the_picture_needs_a_chat_to_go_to(monkeypatch):
    monkeypatch.setattr(phone, "take_screenshot", lambda path: None)
    with pytest.raises(ValueError, match="chat"):
        tools.run_tool("phone_screenshot", {}, {})


def test_the_picture_file_is_removed_even_when_sending_fails(monkeypatch):
    made = []

    def pretend_camera(path):
        made.append(path)
        open(path, "wb").write(b"picture")

    def broken_send(chat_id, path, caption=None):
        raise tools.telegram.TelegramError("could not reach Telegram (Timeout)")

    monkeypatch.setattr(phone, "take_screenshot", pretend_camera)
    monkeypatch.setattr(tools.telegram, "send_photo", broken_send)
    with pytest.raises(Exception, match="Telegram"):
        tools.run_tool("phone_screenshot", {}, {"chat_id": 4242})
    assert made and not os.path.exists(made[0])


def test_the_picture_tool_is_only_on_offer_when_the_phone_server_loaded():
    # The checks run with a small settings file that has no phone in it.
    assert not phone.connected()
    assert "phone_screenshot" not in {tool["name"] for tool in tools.TOOLS}


def test_the_picture_follows_the_phones_own_rules():
    # More steps per message, like the rest of the phone, and refused after email is read.
    assert "phone_screenshot" in tools.LONG_JOB_TOOLS
    assert "phone_screenshot" in tools.WAYS_OUT
