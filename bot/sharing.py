"""Who can see each list: the whole family, just the person who made it, or chosen people.

Private lists ("just me") are kept under a name of their own, like "to-do#p1a2b3c4d" (the
person's mark after the #p), so two people can each have a private "to-do" without knowing about
the other's. People only ever see "to-do" (label_of). Family and shared lists use the plain name,
which is unique in the family. Making a list private, or sharing a private one, moves it between
the two names; renaming moves it too (see move and rename).

A list with no entry here is a family list: every grown-up sees it. That's every list made
before lists could be private, so nothing changes for anyone until they choose. The groceries
always stay a family list (the kids use them on the family iPad).

People are the family app's accounts, by their account id. The app's server hands Buddy the
names that go with them (save_accounts), so Buddy can share "with Priya". Telegram chats aren't
accounts, so they only see family lists.

Saved in list_sharing.json as {"list name": {"owner": "<id>", "people": ["<id>", ...]}}. No
"people" means the family. Only the owner can change who sees a list; a list nobody owns yet
(an old one, or one started on Telegram) can only be changed by the family admin, who then owns it.

Like lists.py, this file knows nothing about AI.
"""

import hashlib
import re

import deliver
import lists
import paths
import store

SHARING_FILE = paths.data("list_sharing.json")
ACCOUNTS_FILE = paths.data("accounts.json")
# Lists that always stay with the whole family.
FAMILY_ONLY = {"groceries"}


def tidy(name):
    # The same as lists.tidy, so a list and its entry here always have the same name.
    return lists.tidy(name or "")


PRIVATE_MARK = re.compile(r"#p[0-9a-f]{8}$")


def private_key(label, owner):
    """Where someone's private list called `label` is kept."""
    return tidy(label) + "#p" + hashlib.sha1(str(owner).encode()).hexdigest()[:8]


def is_private_key(key):
    return bool(PRIVATE_MARK.search(tidy(key)))


def label_of(key):
    """What people see a list called: the name without its private mark."""
    return PRIVATE_MARK.sub("", tidy(key))


def with_labels(text, keys):
    """Text that names lists by where they're kept, rewritten with the names people see."""
    for key in sorted((k for k in keys if is_private_key(k)), key=len, reverse=True):
        text = text.replace(key, label_of(key))
    return text


def resolve(name, viewer, existing):
    """Which list someone means by a name: their own private one if they have it, else the plain one."""
    name = tidy(name)
    if is_private_key(name) or not is_account(viewer):
        return name
    own = private_key(name, viewer)
    return own if own in existing or own in load() else name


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
    """A list someone just started (it had no items): they own it, and with `private` only they see it.

    The name may have been used before by a list that was emptied. Its old setting is only kept
    when it was shared with this person and they didn't ask for "just me" (they're carrying on
    with it); otherwise the new list starts fresh, so "just me" always means just me.
    """
    name = tidy(list_name)
    private = private or is_private_key(name)
    all_sharing = load()
    old = all_sharing.get(name, {})
    if old.get("people") and viewer in old["people"] and not private:
        return
    if not is_account(viewer):
        # Started on Telegram or by a kid: a family list nobody owns.
        if all_sharing.pop(name, None) is not None:
            save(all_sharing)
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
        raise ValueError("only " + (name_of(owner) or "the person who made it") + " can change who sees the " + label_of(name) + " list")
    if not owner and not is_admin(viewer):
        raise ValueError("only the family admin can change who sees the " + label_of(name) + " list, because nobody owns it yet")
    if current.get("people") and viewer not in current["people"]:
        raise ValueError("there is no list called " + label_of(name))
    entry = {"owner": viewer}
    if people:
        known = {a["id"] for a in accounts()}
        chosen = [p for p in dict.fromkeys(people) if p == viewer or p in known]
        entry["people"] = [viewer] + [p for p in chosen if p != viewer]
    # Just me: kept under the person's own name for it. Anyone else: under the plain name.
    label = label_of(name)
    key = private_key(label, viewer) if entry.get("people") == [viewer] else label
    if key != name and (key in lists.load_all() or key in all_sharing):
        if is_private_key(key):
            raise ValueError("you already have a private list called " + label + ". Rename one of them first")
        raise ValueError("there's already a list called " + label + " that others can see. Rename this one first")
    all_sharing[name] = entry
    save(all_sharing)
    if key != name:
        move(name, key)
    return key, "The " + label + " list is now for " + describe(key, viewer) + "."


def move(old, new):
    """Move a list to a new name it's kept under: items, archived or not, who sees it, waiting notes."""
    import list_alerts  # here, not at the top: list_alerts uses this file

    old, new = tidy(old), tidy(new)
    if old in lists.load_all():
        lists.rename_key(old, new)
    all_sharing = load()
    if old in all_sharing:
        all_sharing[new] = all_sharing.pop(old)
        save(all_sharing)
    list_alerts.renamed(old, new)


def rename(key, new_label, viewer):
    """Rename a list. Returns (where it's kept now, a sentence), or raises ValueError saying why not."""
    key = tidy(key)
    new_label = " ".join(tidy(new_label).split())
    if not new_label or len(new_label) > 60 or "#" in new_label or "/" in new_label:
        raise ValueError("a list name is 1 to 60 letters, without # or /")
    if key in FAMILY_ONLY or new_label in FAMILY_ONLY:
        raise ValueError("the groceries list keeps its name")
    existing = lists.load_all()
    if key not in existing or not can_see(key, viewer):
        raise ValueError("there is no list called " + label_of(key))
    if not can_change(key, viewer):
        owner = owner_of(key)
        raise ValueError("only " + ((name_of(owner) or "the person who made it") if owner else "the family admin")
                         + " can rename the " + label_of(key) + " list")
    new_key = private_key(new_label, owner_of(key)) if is_private_key(key) else new_label
    if new_key == key:
        return key, "The list is already called " + new_label + "."
    seen_labels = {label_of(k) for k in visible(existing, viewer) if k != key}
    if new_key in existing or new_key in load() or new_label in seen_labels:
        raise ValueError("there's already a list called " + new_label)
    move(key, new_key)
    return new_key, "Renamed the " + label_of(key) + " list to " + new_label + "."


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
    """The server's list of grown-ups: [{"id": ..., "name": ..., "role": "admin" or "member"}]."""
    clean = [{"id": str(a["id"])[:64], "name": " ".join(str(a.get("name") or "").split())[:60],
              "role": "admin" if a.get("role") == "admin" else "member"}
             for a in given if isinstance(a, dict) and a.get("id")]
    store.write_json(ACCOUNTS_FILE, clean)
    return len(clean)


def is_admin(account_id):
    return any(a["id"] == account_id and a.get("role") == "admin" for a in accounts())


def can_change(list_name, viewer):
    """May this person change who sees the list? Its owner may; for a list nobody owns, the admin."""
    owner = owner_of(list_name)
    return (is_account(viewer) and tidy(list_name) not in FAMILY_ONLY
            and (owner == viewer if owner else is_admin(viewer)))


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
