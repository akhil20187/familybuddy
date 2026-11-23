"""A picture of the virtual phone's screen.

Working the phone (tapping, typing, reading what is on the screen) is done by an outside
program, the 'phone' server in mcp.json. That server answers in words only, so it cannot
show anyone the screen. This file adds the one thing it lacks: a picture.

The picture is taken by 'adb', Android's own tool for talking to a phone from a computer.
It is only ever taken from the phone that mcp.json names after '--device', which is the
virtual practice phone. With no phone named there, no picture is taken at all.
"""

import os
import shutil
import subprocess

import mcp_tools

SERVER = "phone"
# Where Android Studio puts adb on a Mac, for when it is not on the PATH.
USUAL_ADB = os.path.expanduser("~/Library/Android/sdk/platform-tools/adb")
SECONDS = 20
# Every PNG picture file starts with these bytes.
PNG_START = b"\x89PNG\r\n\x1a\n"

TOOL = {
    "name": "phone_screenshot",
    "description": (
        "Send a picture of the phone's screen, as it looks now, to the person in the chat. "
        "Use it when they ask for a screenshot or a picture of the phone. You do not see the "
        "picture yourself: to know what is on the screen, use phone__Snapshot, which gives a "
        "written list and sends nothing to the chat."
    ),
    "input_schema": {"type": "object", "properties": {}},
}


def connected():
    """Whether the phone server's tools were loaded when the bot started."""
    return any(name.split(mcp_tools.JOIN)[0] == SERVER for name in mcp_tools.names())


def device():
    """The one phone a picture may be taken of: the one mcp.json names after '--device'."""
    arguments = mcp_tools.SERVERS.get(SERVER, {}).get("args", [])
    if "--device" not in arguments[:-1]:
        raise ValueError("no phone is named in mcp.json, so no picture was taken.")
    return arguments[arguments.index("--device") + 1]


def find_adb():
    """Where the adb program is on this computer."""
    found = shutil.which("adb") or (USUAL_ADB if os.path.isfile(USUAL_ADB) else None)
    if not found:
        raise ValueError("the 'adb' program was not found on this computer.")
    return found


def take_screenshot(path):
    """Save a picture of the phone's screen as it looks now."""
    command = [find_adb(), "-s", device(), "exec-out", "screencap", "-p"]
    try:
        done = subprocess.run(command, capture_output=True, timeout=SECONDS)
    except subprocess.TimeoutExpired:
        raise ValueError("the phone did not answer within " + str(SECONDS) + " seconds.")
    if done.returncode != 0 or not done.stdout.startswith(PNG_START):
        raise ValueError("the phone gave no picture. Is the virtual phone running?")
    with open(path, "wb") as picture:
        picture.write(done.stdout)
