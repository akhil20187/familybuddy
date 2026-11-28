"""Buddy's clock follows the family's time zone, handed over by the server, unless TZ was set by hand."""

import os
import time

import family_clock
from tests.test_web_door import door, message  # noqa: F401  (door is a fixture)




def test_the_server_sets_the_family_clock_and_it_is_remembered(door, monkeypatch):
    monkeypatch.setattr(family_clock, "_STARTED_WITH", "")
    monkeypatch.setenv("TZ", "UTC")
    try:
        assert door("PUT", "/clock", {"tz": "Asia/Kolkata"}) == (200, {"applied": True})
        assert os.environ["TZ"] == "Asia/Kolkata"
        assert time.strftime("%z") == "+0530"
        monkeypatch.setenv("TZ", "UTC")
        family_clock.load_saved()
        assert os.environ["TZ"] == "Asia/Kolkata"
        assert door("PUT", "/clock", {"tz": "Nowhere/Land"})[0] == 400
        assert door("PUT", "/clock", {"tz": "../../etc/passwd"})[0] == 400
    finally:
        os.environ["TZ"] = "UTC"
        time.tzset()


def test_a_time_zone_set_by_hand_wins(tmp_list, monkeypatch):
    monkeypatch.setattr(family_clock, "_STARTED_WITH", "Europe/London")
    monkeypatch.setenv("TZ", "Europe/London")
    try:
        assert family_clock.apply("Asia/Kolkata") is False
        assert os.environ["TZ"] == "Europe/London"
    finally:
        os.environ["TZ"] = "UTC"
        time.tzset()
