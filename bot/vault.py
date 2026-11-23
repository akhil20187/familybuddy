"""The logins vault: website logins the family saved in the app (Me → Logins for Buddy).

The app's server keeps them locked in its database and hands them to Buddy over the private
door (PUT /logins), again whenever Buddy restarts. Here they are kept in memory only: never
written to Buddy's disk, never shown to the AI model. Buddy signs in with one through
agent-browser (see browser.sign_in); the model only ever names which login to use.

`users` is who may use them (for now, the family's admin).
"""

import re

LOGINS = {}  # name, lower case -> {"name", "url", "username", "password"}
USERS = set()
version = None  # which list from the server is in use; None until it sends one

WEB_ADDRESS = re.compile(r"https://[^\s]+")


def apply(given):
    """Replace every login with the server's list. Raises ValueError for a broken list."""
    global version
    found = {}
    for login in (given or {}).get("logins") or []:
        name = " ".join(str(login.get("name") or "").split())
        url, username, password = str(login.get("url") or ""), str(login.get("username") or ""), str(login.get("password") or "")
        if not (name and username and password and WEB_ADDRESS.fullmatch(url)):
            raise ValueError("each login needs a name, a username, a password and a web address starting https://")
        found[name.lower()] = {"name": name, "url": url, "username": username, "password": password}
    LOGINS.clear()
    LOGINS.update(found)
    USERS.clear()
    USERS.update(str(u) for u in (given or {}).get("users") or [])
    version = given.get("version") if given else None


def find(name):
    return LOGINS.get(" ".join(str(name or "").split()).lower())


def names():
    return sorted(login["name"] for login in LOGINS.values())


def may_use(person_id):
    return str(person_id) in USERS
