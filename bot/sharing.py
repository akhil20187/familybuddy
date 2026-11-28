"""Who can see each list: the whole family, just the person who made it, or chosen people.

A list with no entry here is a family list: every grown-up sees it. That's every list made
before lists could be private, so nothing changes for anyone until they choose. The groceries
always stay a family list (the kids use them on the family iPad).

People are the family app's accounts, by their account id. The app's server hands Buddy the
names that go with them (save_accounts), so Buddy can share "with Priya". Telegram chats aren't
accounts, so they only see family lists.

Saved in list_sharing.json as {"list name": {"owner": "<id>", "people": ["<id>", ...]}}. No
"people" means the family. Only the owner can change who sees a list; a list nobody owns yet
(an old one) can be changed by any grown-up, who then owns it.

Like lists.py, this file knows nothing about AI.
"""

import deliver
import paths
import store

SHARING_FILE = paths.data("list_sharing.json")
ACCOUNTS_FILE = paths.data("accounts.json")
# Lists that always stay with the whole family.
FAMILY_ONLY = {"groceries"}


def tidy(name):
    return " ".join(str(name or "").lower().split())


def viewer_of(chat_id):
    """Whose chat this is: the account id in 'app:<id>' or 'app:<id>#<thread>'. None for Telegram.

    A kid on the family iPad is 'kid:<id>': no list is ever shared with that, so kids see only
    family lists (and the kids' rules allow only the groceries anyway).
    """
    text = str(chat_id or "")
    if not text.startswith("app:") or text.startswith("app:*"):
        return None
    return text[4:].split("#")[0] or None


def load():
    saved = store.read_json(SHARING_FILE, dict)
    return saved if isinstance(saved, dict) else {}


def save(all_sharing):
    store.write_json(SHARING_FILE, all_sharing)


def people_of(list_name):
    """The ids who can see a list, or None if it's a family list."""
    people = load().get(tidy(list_name), {}).get("people")
    return list(people) if people else None


def owner_of(list_name):
    return load().get(tidy(list_name), {}).get("owner")


def can_see(list_name, viewer):
    people = people_of(list_name)
    return people is None or (viewer is not None and viewer in people)


def visible(list_names, viewer):
    return {name for name in list_names if can_see(name, viewer)}


def is_hidden_from(list_name, viewer, existing):
    """Is this name already someone else's list that this person can't see?"""
    name = tidy(list_name)
    return (name in existing or name in load()) and not can_see(name, viewer)


def is_account(viewer):
    return bool(viewer) and not str(viewer).startswith("kid:")


def note_new_list(list_name, viewer, private=False):
    """A list someone just started: they own it, and with `private` only they see it."""
    name = tidy(list_name)
    all_sharing = load()
    if name in all_sharing or not is_account(viewer):
        return
    all_sharing[name] = {"owner": viewer, **({"people": [viewer]} if private and name not in FAMILY_ONLY else {})}
    save(all_sharing)


def set_people(list_name, viewer, people):
    """Choose who sees a list: None or [] for the whole family, else these ids (the owner always
    included). Returns a sentence, or raises ValueError saying why not."""
    name = tidy(list_name)
    if not is_account(viewer):
        raise ValueError("only a grown-up in the family app can change who sees a list")
    if name in FAMILY_ONLY and people:
        raise ValueError("the " + name + " list always stays with the whole family")
    all_sharing = load()
    current = all_sharing.get(name, {})
    owner = current.get("owner")
    if owner and owner != viewer:
        raise ValueError("only " + (name_of(owner) or "the person who made it") + " can change who sees the " + name + " list")
    if current.get("people") and viewer not in current["people"]:
        raise ValueError("there is no list called " + name)
    entry = {"owner": viewer}
    if people:
        known = {a["id"] for a in accounts()}
        chosen = [p for p in dict.fromkeys(people) if p == viewer or p in known]
        entry["people"] = [viewer] + [p for p in chosen if p != viewer]
    all_sharing[name] = entry
    save(all_sharing)
    return "The " + name + " list is now for " + describe(name, viewer) + "."


def describe(list_name, viewer):
    """'the whole family', 'just you', or 'you and Priya'."""
    people = people_of(list_name)
    if people is None:
        return "the whole family"
    others = [name_of(p) or "someone" for p in people if p != viewer]
    if not others:
        return "just you" if viewer in people else "just " + (name_of(people[0]) or "one person")
    return ("you and " if viewer in people else "") + ", ".join(others)


def audience(list_name, leave_out=None):
    """The outbox address for everyone who sees a list, optionally leaving one person out."""
    people = people_of(list_name)
    address = deliver.FAMILY if people is None else deliver.to_people(people)
    return address + ("!" + str(leave_out) if leave_out else "")


# ---- The family's accounts, from the app's server ----

def accounts():
    saved = store.read_json(ACCOUNTS_FILE, list)
    return [a for a in saved if isinstance(a, dict) and a.get("id")] if isinstance(saved, list) else []


def save_accounts(given):
    """The server's list of grown-ups: [{"id": ..., "name": ...}]."""
    clean = [{"id": str(a["id"])[:64], "name": " ".join(str(a.get("name") or "").split())[:60]}
             for a in given if isinstance(a, dict) and a.get("id")]
    store.write_json(ACCOUNTS_FILE, clean)
    return len(clean)


def name_of(account_id):
    return next((a["name"] for a in accounts() if a["id"] == account_id), None)


def ids_for(names):
    """Account ids for first or full names. Returns (ids, names not found)."""
    found, missing = [], []
    for raw in names:
        wanted = tidy(raw)
        match = next((a["id"] for a in accounts()
                      if tidy(a["name"]) == wanted or tidy(a["name"]).split(" ")[0] == wanted), None)
        (found.append(match) if match else missing.append(str(raw)))
    return found, missing
