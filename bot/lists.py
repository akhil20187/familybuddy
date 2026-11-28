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

import paths
import json
import re
import store
from datetime import date, datetime

# Where all the lists are saved.
LISTS_FILE = paths.data("lists.json")
# The grocery-only file from before we had many lists. Read once, to carry it over.
OLD_GROCERY_FILE = paths.data("groceries.json")
# Settings about whole lists, such as which ones are archived.
META_FILE = paths.data("lists_meta.json")

# Grocery sections, as in the app's design, and words that place an item in one.
# Buddy can also name the section itself; anything unknown goes under "Other".
SECTIONS = {
    "Fruit and veg": "banana apple mango orange grape papaya guava pomegranate lemon lime tomato onion potato "
                     "garlic ginger chilli chili coriander dhania mint pudina spinach palak methi carrot beans "
                     "peas cabbage cauliflower gobi brinjal baingan okra bhindi cucumber capsicum pumpkin lauki "
                     "gourd beetroot radish mooli curry leaves coconut fruit veg vegetable",
    "Dairy and eggs": "milk curd dahi yogurt yoghurt paneer cheese butter ghee cream egg eggs buttermilk lassi",
    "Staples": "atta flour maida rice dal daal lentil toor moong masoor chana rajma besan sooji rava poha "
               "sugar salt oil jaggery gur spice masala turmeric haldi jeera cumin mustard rai pepper "
               "hing tea coffee",
    "Breakfast and bakery": "bread roti chapati paratha bun pav cornflakes oats muesli cereal jam honey biscuit "
                            "biscuits rusk cake",
    "Snacks and drinks": "chips namkeen snack chocolate juice soda cola water noodles maggi pasta sauce ketchup "
                         "pickle",
    "Meat and fish": "chicken mutton fish prawn prawns meat",
    "Household": "soap detergent dishwash vim surf harpic phenyl cleaner tissue foil garbage bags broom "
                 "mop bulb battery matchbox agarbatti",
    "Personal care": "toothpaste toothbrush shampoo conditioner lotion cream deodorant razor sanitary pads "
                     "diapers sunscreen",
}
SECTION_ORDER = list(SECTIONS) + ["Other"]


def guess_section(name):
    """Which grocery section an item belongs in, from the words in its name."""
    words = re.findall(r"[a-z]+", name.lower())
    for section, known in SECTIONS.items():
        known_words = set(known.split())
        if any(w in known_words or w.rstrip("s") in known_words or w.rstrip("es") in known_words for w in words):
            return section
    return "Other"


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
        # Kept only from saved data: add_items drops these when they come from the model.
        "done": entry.get("done") if isinstance(entry.get("done"), dict) else None,
        "archived": entry.get("archived"),
        "section": entry.get("section"),
    }


def merge(items, new):
    """Put `new` into `items`. Returns "added", "updated" or "already"."""
    for existing in items:
        if existing["name"] != new["name"]:
            continue
        if existing.get("done") or existing.get("archived"):
            # Bought or cleared before, and needed again: back on the list, as new.
            existing.pop("done", None)
            existing.pop("archived", None)
            existing["added"] = date.today().isoformat()
            if new.get("by"):
                existing["by"] = new["by"]
            return "added"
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
    for key in ("by", "done", "archived", "section"):
        if not new.get(key):
            new.pop(key, None)  # only kept when there is something to keep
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
    """Read a file. A missing file gives None; a damaged one is refused (see store.py)."""
    return store.read_json(path, None)


def load_all():
    """Read every list. Returns {"groceries": [...], "repairs": [...]}."""
    saved = read_json(LISTS_FILE)
    if isinstance(saved, dict):
        all_lists = {tidy(name): clean(entries, tidy(name)) for name, entries in saved.items()}
        return {name: items for name, items in all_lists.items() if items}

    # No lists file yet. Carry over the old grocery list if there is one.
    old = clean(read_json(OLD_GROCERY_FILE), "groceries")
    return {"groceries": old} if old else {}


def load_meta():
    meta = read_json(META_FILE)
    return meta if isinstance(meta, dict) else {}


def save_meta(meta):
    store.write_json(META_FILE, meta)


def set_list_archived(list_name, archived):
    """Archive a whole list (a one-off list that is finished), or bring it back."""
    list_name = tidy(list_name)
    meta = load_meta()
    names = set(meta.get("archived", []))
    names.add(list_name) if archived else names.discard(list_name)
    meta["archived"] = sorted(names)
    save_meta(meta)
    return ("Archived the " if archived else "Brought back the ") + list_name + " list."


def rename_key(old, new):
    """Move a whole list to a new name: its items and whether it's archived. Raises ValueError
    if the new name is taken or the old list isn't there."""
    old, new = tidy(old), tidy(new)
    all_lists = load_all()
    if old not in all_lists:
        raise ValueError("there is no list called " + old)
    if new in all_lists:
        raise ValueError("there is already a list called " + new)
    all_lists[new] = all_lists.pop(old)
    save_all(all_lists)
    meta = load_meta()
    if old in meta.get("archived", []):
        meta["archived"] = sorted((set(meta["archived"]) - {old}) | {new})
        save_meta(meta)


def save_all(all_lists):
    """Write every list to the file. Empty lists are dropped."""
    store.write_json(LISTS_FILE, {name: items for name, items in all_lists.items() if items})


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
    """What is still to do on one list, in its everyday form. Ticked-off items are left out."""
    return [
        {"name": item["name"], "due": item["due"], "fields": item["fields"]}
        for item in load_all().get(tidy(list_name), [])
        if not item.get("done") and not item.get("archived")
    ]


def names(list_name):
    """Just the item names on one list."""
    return [item["name"] for item in items(list_name)]


def show_lists(only=None, note=None):
    """Every list with how much is on it. `only` limits it to these names (the ones this person
    may see); `note(name)` adds a few words to each, like who sees it."""
    all_lists = {n: e for n, e in load_all().items() if only is None or n in only}
    if not all_lists:
        return "There are no lists yet."
    parts = []
    for name, entries in all_lists.items():
        entries = [i for i in entries if not i.get("done") and not i.get("archived")]
        summary = str(len(entries)) + (" item" if len(entries) == 1 else " items")
        used = fields_used(entries)
        if used:
            summary += "; fields: " + ", ".join(used)
        if note:
            summary += "; " + note(name)
        parts.append(name + " (" + summary + ")")
    return "Lists: " + ", ".join(parts) + "."


def show_list(list_name, only=None):
    list_name = tidy(list_name)
    entries = items(list_name)
    everything = load_all().get(list_name) if only is None or list_name in only else None
    if not everything:
        return "There is no list called " + list_name + ". " + show_lists(only)
    bought = [i["name"] for i in everything if i.get("done") and not i.get("archived")]
    text = list_name + ": " + (", ".join(label(item) for item in entries) if entries else "nothing left on it") + "."
    if bought:
        text += " Bought or done recently (ticked off, not on the list): " + ", ".join(bought) + "."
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


def summary(only=None):
    """Every list with how much is left and how much was ticked off, for the app's Lists screen.
    `only` limits it to these names (the ones this person may see)."""
    archived = set(load_meta().get("archived", []))
    return [
        {
            "name": name,
            "count": sum(1 for i in entries if not i.get("done") and not i.get("archived")),
            "done": sum(1 for i in entries if i.get("done") and not i.get("archived")),
            "archived": name in archived,
        }
        for name, entries in load_all().items()
        if only is None or name in only
    ]


def full_items(list_name):
    """One list in full, with who added and ticked each thing and when, for the app."""
    return [
        {"name": item["name"], "due": item["due"], "fields": item["fields"],
         "added": item.get("added"), "by": item.get("by"), "done": item.get("done"),
         "archived": item.get("archived"),
         "section": item.get("section") or (guess_section(item["name"]) if tidy(list_name) == "groceries" else None)}
        for item in load_all().get(tidy(list_name), [])
    ]


def edit_item(list_name, old_name, new_text):
    """Change one item from the app: "Apple, 3" becomes name "apple" with quantity 3.

    Text after the first comma is the amount on groceries, and a note on other lists.
    Who added it and when stay the same. Raises ValueError if the new name is already
    on the list or the item is not found.
    """
    list_name = tidy(list_name)
    name_part, _, rest = str(new_text).partition(",")
    new_name, rest = tidy(name_part), rest.strip()
    if not new_name:
        raise ValueError("type what the item is")
    all_lists = load_all()
    current = all_lists.get(list_name, [])
    item = next((i for i in current if i["name"] == tidy(old_name) and not i.get("archived")), None)
    if item is None:
        raise ValueError("that item is not on the list")
    if new_name != item["name"] and any(i["name"] == new_name and i is not item for i in current):
        raise ValueError(new_name + " is already on the list")
    item["name"] = new_name
    field = "quantity" if list_name == "groceries" else "note"
    other = {k: v for k, v in item["fields"].items() if k not in ("quantity", "note")}
    item["fields"] = {**other, **({field: rest} if rest else {})}
    if list_name == "groceries":
        item["section"] = guess_section(new_name)
    save_all(all_lists)
    return "Changed to " + label(item) + " on " + list_name + "."


def tick_items(list_name, item_names, by=None):
    """Mark things as bought or done. They stay on the list, ticked, until archived."""
    list_name = tidy(list_name)
    all_lists = load_all()
    current = all_lists.get(list_name, [])
    ticked, missing = [], []
    for raw in as_entries(item_names):
        name = as_item(raw)["name"]
        match = next((i for i in current if i["name"] == name and not i.get("done")), None)
        if match:
            match["done"] = {"by": str(by) if by else None, "at": datetime.now().isoformat(timespec="minutes")}
            ticked.append(name)
        elif name:
            missing.append(name)
    save_all(all_lists)
    parts = []
    if ticked:
        parts.append("Ticked off on " + list_name + ": " + ", ".join(ticked) + ".")
    if missing:
        parts.append("Not on the list: " + ", ".join(missing) + ".")
    return " ".join(parts) or "Nothing to tick off."


def untick_items(list_name, item_names):
    """Undo a tick: the thing goes back on the list."""
    list_name = tidy(list_name)
    all_lists = load_all()
    for raw in as_entries(item_names):
        name = as_item(raw)["name"]
        for item in all_lists.get(list_name, []):
            if item["name"] == name:
                item.pop("done", None)
                item.pop("archived", None)
    save_all(all_lists)
    return "Put back on " + list_name + "."


def clear_list(list_name):
    """Start a list fresh: everything on it, left or ticked, is tidied into its history."""
    list_name = tidy(list_name)
    all_lists = load_all()
    now = datetime.now().isoformat(timespec="minutes")
    for item in all_lists.get(list_name, []):
        item.setdefault("archived", now)
        if not item.get("archived"):
            item["archived"] = now
    save_all(all_lists)
    return "Cleared the " + list_name + " list. Everything on it is in its history."


def archive_done(list_name):
    """Tidy away everything ticked off. It is kept, marked archived, so it can still be looked back at."""
    list_name = tidy(list_name)
    all_lists = load_all()
    now = datetime.now().isoformat(timespec="minutes")
    count = 0
    for item in all_lists.get(list_name, []):
        if item.get("done") and not item.get("archived"):
            item["archived"] = now
            count += 1
    save_all(all_lists)
    return "Archived " + str(count) + " ticked-off item" + ("" if count == 1 else "s") + " on " + list_name + "."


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
        # Ticks and archiving happen only through their own actions, never by adding.
        item.pop("done", None)
        item.pop("archived", None)
        if list_name == "groceries":
            if item.get("section") not in SECTIONS:
                item["section"] = guess_section(item["name"])
        else:
            item.pop("section", None)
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
    # Adding to a finished, archived list brings it back.
    if list_name in load_meta().get("archived", []):
        set_list_archived(list_name, False)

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
