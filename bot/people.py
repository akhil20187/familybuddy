"""Family members who have no account of their own yet, such as the kids.

Each has a name, whether they are a kid or a grown-up, an optional school class,
and a colour used for them on the calendar. Saved in people.json.
"""

import json
import uuid

PEOPLE_FILE = "people.json"

# Colours from the designs: Aarav blue, Riya purple, Dadi green, Dadu brown, and more.
COLOURS = ["#2F6DB5", "#8A4FB0", "#1E6B3C", "#8A6A1E", "#2D7F86", "#B8321F", "#C2701E", "#5B5F97"]


def all_people():
    try:
        with open(PEOPLE_FILE) as f:
            saved = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return []
    return saved if isinstance(saved, list) else []


def save(everyone):
    with open(PEOPLE_FILE, "w") as f:
        json.dump(everyone, f, indent=2)


def add_person(name, kind="kid", class_name=""):
    name = " ".join(str(name or "").split())[:40]
    if not name:
        raise ValueError("type the person's name")
    everyone = all_people()
    if any(p["name"].lower() == name.lower() for p in everyone):
        raise ValueError(name + " is already in the family")
    used = {p.get("colour") for p in everyone}
    colour = next((c for c in COLOURS if c not in used), COLOURS[len(everyone) % len(COLOURS)])
    person = {
        "id": uuid.uuid4().hex[:10],
        "name": name,
        "kind": "grown-up" if kind == "grown-up" else "kid",
        "class_name": " ".join(str(class_name or "").split())[:20],
        "colour": colour,
    }
    everyone.append(person)
    save(everyone)
    return person


def change_person(person_id, changes):
    everyone = all_people()
    person = next((p for p in everyone if p["id"] == person_id), None)
    if person is None:
        raise ValueError("no such person")
    if "name" in changes:
        new = " ".join(str(changes["name"] or "").split())[:40]
        if not new:
            raise ValueError("type the person's name")
        if any(p is not person and p["name"].lower() == new.lower() for p in everyone):
            raise ValueError(new + " is already in the family")
        person["name"] = new
    if "class_name" in changes:
        person["class_name"] = " ".join(str(changes["class_name"] or "").split())[:20]
    if changes.get("kind") in ("kid", "grown-up"):
        person["kind"] = changes["kind"]
    save(everyone)
    return person


def remove_person(person_id):
    save([p for p in all_people() if p["id"] != person_id])
