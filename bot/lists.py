"""Keeps the family's lists and saves them to a file.

A list can be anything: groceries, repairs, bills, contacts. This file
knows nothing about AI. Each action returns a plain sentence saying what
happened, because the model will read that sentence.

Each item has:
    name    - what it is: "eggs", "fix kitchen tap", "ramesh plumber"
    due     - a date it is needed by, written 2026-11-20. Can be empty.
    fields  - anything else, as labelled pieces. Different lists use different
              ones: a contact has phone and area, a bill has amount, a grocery
              item has quantity. Can be empty.
Items are matched by name, so "eggs" and "10 eggs" are the same item.

`due` has its own place because our own code (reminders, later) needs to
find dates without asking the model. Everything else goes in fields.
"""

import json
import re
from datetime import date

# Where all the lists are saved.
LISTS_FILE = "lists.json"
# The grocery-only file from before we had many lists. Read once, to carry it over.
OLD_GROCERY_FILE = "groceries.json"


def tidy(text):
    """Make 'Milk', ' milk ' and 'MILK' all become 'milk'."""
    return str(text).strip().lower()


def as_item(entry, list_name=""):
    """Turn whatever we were given into {"name": ..., "due": ..., "fields": {...}}.

    Accepts the proper shape, a bare name like "milk", and older saved styles.
    """
    # Older styles had one unlabelled extra. Give it a sensible label.
    old_label = "quantity" if list_name == "groceries" else "note"

    if not isinstance(entry, dict):
        text = str(entry).strip()
        old_style = re.match(r"^(.*?)\s*\((.+)\)$", text)  # "eggs (10)"
        if old_style:
            return {"name": tidy(old_style.group(1)), "due": None, "fields": {old_label: old_style.group(2).strip()}}
        return {"name": tidy(text), "due": None, "fields": {}}

    fields = {}
    given = entry.get("fields")
    for key, value in (given.items() if isinstance(given, dict) else []):
        # Keep empty values for now: an empty value means "remove this field".
        fields[tidy(key)] = str(value if value is not None else "").strip()
    if entry.get("quantity"):
        fields.setdefault("quantity", str(entry["quantity"]).strip())
    if entry.get("detail"):
        fields.setdefault(old_label, str(entry["detail"]).strip())

    return {
        "name": tidy(entry.get("name", "")),
        "due": str(entry.get("due") or "").strip() or None,
        "fields": fields,
        "added": entry.get("added"),
        "by": entry.get("by"),
    }


def merge(items, new):
    """Put `new` into `items`. Returns "added", "updated" or "already"."""
    for existing in items:
        if existing["name"] != new["name"]:
            continue
        changed = False
        if new["due"] and new["due"] != existing["due"]:
            existing["due"] = new["due"]
            changed = True
        for key, value in new["fields"].items():
            if value == "" and key in existing["fields"]:
                del existing["fields"][key]  # an empty value removes the field
                changed = True
            elif value and existing["fields"].get(key) != value:
                existing["fields"][key] = value
                changed = True
        return "updated" if changed else "already"

    new["fields"] = {key: value for key, value in new["fields"].items() if value}
    if not new.get("by"):
        new.pop("by", None)  # only kept when we know who added it
    # Note the day it joined the list, so the agent can later notice things that have sat a long time.
    if not new.get("added"):
        new["added"] = date.today().isoformat()
    items.append(new)
    return "added"


def clean(entries, list_name):
    """Tidy a saved list, joining up any duplicates."""
    items = []
    for entry in entries if isinstance(entries, list) else []:
        item = as_item(entry, list_name)
        if item["name"]:
            merge(items, item)
    return items


def read_json(path):
    """Read a file. A missing or damaged file gives None."""
    try:
        with open(path) as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def load_all():
    """Read every list. Returns {"groceries": [...], "repairs": [...]}."""
    saved = read_json(LISTS_FILE)
    if isinstance(saved, dict):
        all_lists = {tidy(name): clean(entries, tidy(name)) for name, entries in saved.items()}
        return {name: items for name, items in all_lists.items() if items}

    # No lists file yet. Carry over the old grocery list if there is one.
    old = clean(read_json(OLD_GROCERY_FILE), "groceries")
    return {"groceries": old} if old else {}


def save_all(all_lists):
    """Write every list to the file. Empty lists are dropped."""
    with open(LISTS_FILE, "w") as f:
        json.dump({name: items for name, items in all_lists.items() if items}, f, indent=2)


def fields_used(entries):
    """Every field label used anywhere on a list, in the order first seen.

    "note" is left out on purpose. It is the catch-all for leftovers, and if we
    reported it as a label to reuse, the model would put every fact into it.
    """
    labels = []
    for item in entries:
        for key in item["fields"]:
            if key != "note" and key not in labels:
                labels.append(key)
    return labels


def label(item):
    """How an item reads in a sentence: 'ramesh plumber (phone: 98450 12345, area: Koramangala)'."""
    extras = [key + ": " + value for key, value in item["fields"].items()]
    if item["due"]:
        extras.append("due " + item["due"])
    return item["name"] + (" (" + ", ".join(extras) + ")" if extras else "")


def items(list_name):
    """Everything on one list, in its everyday form (without the added-on date)."""
    return [
        {"name": item["name"], "due": item["due"], "fields": item["fields"]}
        for item in load_all().get(tidy(list_name), [])
    ]


def names(list_name):
    """Just the item names on one list."""
    return [item["name"] for item in items(list_name)]


def show_lists():
    all_lists = load_all()
    if not all_lists:
        return "There are no lists yet."
    parts = []
    for name, entries in all_lists.items():
        summary = str(len(entries)) + (" item" if len(entries) == 1 else " items")
        used = fields_used(entries)
        if used:
            summary += "; fields: " + ", ".join(used)
        parts.append(name + " (" + summary + ")")
    return "Lists: " + ", ".join(parts) + "."


def show_list(list_name):
    list_name = tidy(list_name)
    entries = items(list_name)
    if not entries:
        return "There is no list called " + list_name + ". " + show_lists()
    text = list_name + ": " + ", ".join(label(item) for item in entries) + "."
    used = fields_used(entries)
    if used:
        text += " Fields used on this list: " + ", ".join(used) + "."
    return text


def as_entries(given):
    """The items a tool call sent, as a proper list.

    A small model sometimes sends the list as text, like '[{"name": "cupboard"}]' or just
    'bread'. Text must never be gone through letter by letter, which would add "[", "{", "n"...
    """
    if isinstance(given, list):
        return given
    if isinstance(given, dict):
        return [given]
    if isinstance(given, str):
        text = given.strip()
        if text.startswith(("[", "{")):
            try:
                return as_entries(json.loads(text))
            except ValueError:
                pass
        return [text] if text else []
    return []


def summary():
    """Every list with how many things are on it, for the app's Lists screen."""
    return [{"name": name, "count": len(entries)} for name, entries in load_all().items()]


def full_items(list_name):
    """One list in full, with when and by whom each thing was added, for the app."""
    return [
        {"name": item["name"], "due": item["due"], "fields": item["fields"],
         "added": item.get("added"), "by": item.get("by")}
        for item in load_all().get(tidy(list_name), [])
    ]


def add_items(list_name, entries, by=None):
    """Add things to a list. by is the first name of whoever asked, kept with each new item."""
    list_name = tidy(list_name)
    entries = as_entries(entries)
    all_lists = load_all()
    current = all_lists.setdefault(list_name, [])
    fields_before = fields_used(current)
    outcomes = {"added": [], "updated": [], "already": []}
    new_fields = []

    for entry in entries:
        item = as_item(entry, list_name)
        if not item["name"]:
            continue
        # Who added it comes only from the program, never from the item itself (the model writes those).
        item.pop("by", None)
        if by:
            item["by"] = str(by)
        for key, value in item["fields"].items():
            if value and key not in fields_before and key not in new_fields:
                new_fields.append(key)
        outcome = merge(current, item)
        # Report the item as it now stands on the list.
        now = next(i for i in current if i["name"] == item["name"])
        outcomes[outcome].append(label(now))
    save_all(all_lists)

    parts = []
    if outcomes["added"]:
        parts.append("Added to " + list_name + ": " + ", ".join(outcomes["added"]) + ".")
    if outcomes["updated"]:
        parts.append("Updated: " + ", ".join(outcomes["updated"]) + ".")
    if outcomes["already"]:
        parts.append("Already on the list: " + ", ".join(outcomes["already"]) + ".")
    # If the list already had fields and a different label just appeared, say so.
    # The model can then fix a slip like "mobile" when the list uses "phone".
    if fields_before and new_fields:
        parts.append(
            "New field on this list: " + ", ".join(new_fields) + ". "
            "Fields already in use: " + ", ".join(fields_before) + "."
        )
    return " ".join(parts) or "Nothing to add."


def remove_items(list_name, item_names):
    list_name = tidy(list_name)
    item_names = as_entries(item_names)
    all_lists = load_all()
    current = all_lists.get(list_name, [])
    removed, missing = [], []
    for raw in item_names:
        name = as_item(raw)["name"]
        if not name:
            continue
        match = next((i for i in current if i["name"] == name), None)
        if match:
            current.remove(match)
            removed.append(name)
        else:
            missing.append(name)
    save_all(all_lists)

    parts = []
    if removed:
        parts.append("Removed from " + list_name + ": " + ", ".join(removed) + ".")
    if missing:
        parts.append("Not on the list: " + ", ".join(missing) + ".")
    return " ".join(parts) or "Nothing to remove."
