"""Buddy knows which Family papers are saved (titles only), so it can send the right one."""

import pytest

import papers_list
from tests.test_web_door import door  # noqa: F401

@pytest.fixture(autouse=True)
def forget_afterwards(monkeypatch):
    """Each check starts and ends with no list, so nothing leaks into other checks."""
    monkeypatch.setattr(papers_list, "PAPERS", [])
    monkeypatch.setattr(papers_list, "version", None)


GIVEN = {"version": "v1", "papers": [
    {"id": 12, "title": "Asha's passport", "person": "Asha", "expires": "2030-01-01"},
    {"id": 13, "title": "Car insurance", "person": "", "expires": None},
]}


def test_the_list_holds_titles_not_files():
    papers_list.apply({**GIVEN, "papers": [{**GIVEN["papers"][0], "data": "c2VjcmV0"}]})
    assert papers_list.PAPERS == [{"id": 12, "title": "Asha's passport", "person": "Asha", "expires": "2030-01-01"}]
    assert papers_list.version == "v1"
    assert "c2VjcmV0" not in papers_list.describe()


def test_find_by_number_or_title():
    papers_list.apply(GIVEN)
    assert papers_list.find("12")["title"] == "Asha's passport"
    assert papers_list.find(13)["title"] == "Car insurance"
    assert papers_list.find("  car INSURANCE ")["id"] == 13
    assert papers_list.find("passport") is None  # a guess is not a match; Buddy says which ones exist
    assert "Asha's passport" in papers_list.describe() and "Car insurance" in papers_list.describe()


def test_the_door_takes_the_list_and_health_says_which_version(door):  # noqa: F811
    status, _ = door("PUT", "/papers", GIVEN)
    assert status == 200 and papers_list.find(12)
    assert door("GET", "/health")[1]["papers_version"] == "v1"
    assert door("PUT", "/papers", {"papers": [{"title": ""}]})[0] == 400
