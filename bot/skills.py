"""Skills: how-to cards the bot reads only when a job calls for one.

AGENTS.md is sent with every single message, so every word in it costs something
every time. A skill is different. The model always sees only each card's name and
one-line description. It asks for the full card when a message needs it.

The cards follow the open Agent Skills format (agentskills.io), the same one
Claude Code and other agents use, so a card written for them can be dropped in here:

    skills/
      weekly-meal-plan/
        SKILL.md          the card: a name and description on top, then the steps
        references/...    optional extra files, read only when the card points to them

What this bot does not do: run scripts. A card that needs a script to be run, or
needs tools this bot does not have, will load but cannot be carried out in full.

A card is instructions, and the bot follows instructions. So only put a card here
after reading it yourself, exactly as you would with AGENTS.md.

See what the bot found:  .venv/bin/python skills.py
"""

import os
import re

import yaml

HERE = os.path.dirname(os.path.abspath(__file__))
# Where cards are looked for, in order. If two cards share a name, the first one found wins.
# '.agents/skills' is the folder name many agents share, so cards installed there work too.
FOLDERS = [os.path.join(HERE, "skills"), os.path.join(HERE, ".agents", "skills")]

CARD = "SKILL.md"
# The standard's rule for a name: lowercase letters, numbers and single hyphens.
NAME_SHAPE = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")
MAX_NAME = 64
MAX_DESCRIPTION = 1024
# At most this many extra files are listed for one card, and this much of one file is handed over.
MAX_FILES_LISTED = 50
MAX_FILE_LETTERS = 20000


def split_card(words):
    """Split a card into its top part (between the two '---' lines) and its steps."""
    lines = words.lstrip("﻿").splitlines()
    if not lines or lines[0].strip() != "---":
        return None, None
    for number in range(1, len(lines)):
        if lines[number].strip() == "---":
            return "\n".join(lines[1:number]), "\n".join(lines[number + 1:]).strip()
    return None, None


def read_top(top):
    """Turn the top part into a dict of fields. None if it cannot be understood."""
    try:
        fields = yaml.safe_load(top)
    except yaml.YAMLError:
        # Cards written for other programs often have a bare colon in a value
        # ("description: Use when: ..."). Put such values in quotes and try once more.
        mended = []
        for line in top.splitlines():
            label, colon, value = line.partition(": ")
            if colon and re.fullmatch(r"[A-Za-z-]+", label) and ": " in value and value[:1] not in "\"'|>":
                line = label + ': "' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'
            mended.append(line)
        try:
            fields = yaml.safe_load("\n".join(mended))
        except yaml.YAMLError:
            return None
    return fields if isinstance(fields, dict) else None


def extra_files(home):
    """The other files in a card's folder, as paths from that folder. Hidden ones are left out."""
    found = []
    for folder, subfolders, files in os.walk(home):
        subfolders[:] = sorted(name for name in subfolders if not name.startswith(".") and name != "__pycache__")
        for name in sorted(files):
            path = os.path.relpath(os.path.join(folder, name), home)
            if path != CARD and not name.startswith("."):
                found.append(path.replace(os.sep, "/"))
    return found[:MAX_FILES_LISTED]


def read_card(home):
    """Read one skill folder. Returns (the skill or None, a list of problems worth telling a person)."""
    folder_name = os.path.basename(home)
    try:
        with open(os.path.join(home, CARD), encoding="utf-8") as f:
            top, body = split_card(f.read())
    except (OSError, UnicodeDecodeError):
        return None, [folder_name + ": the SKILL.md file could not be read, so it was skipped."]
    fields = read_top(top) if top is not None else None
    if fields is None:
        return None, [folder_name + ": the top part of SKILL.md (between the two '---' lines) is missing "
                      "or cannot be understood, so it was skipped."]

    description = str(fields.get("description") or "").strip()
    if not description:
        return None, [folder_name + ": it has no description, so the bot could not tell when to use it. Skipped."]

    # Small faults are reported but do not stop a card from loading, because cards
    # written for other programs do not always keep to every rule.
    problems = []
    name = str(fields.get("name") or "").strip()
    if not name:
        name = folder_name
        problems.append(folder_name + ": it has no name, so the folder name is used.")
    else:
        if name != folder_name:
            problems.append(name + ": the name should be the same as its folder, which is '" + folder_name + "'.")
        if not NAME_SHAPE.fullmatch(name) or len(name) > MAX_NAME:
            problems.append(name + ": a name should be lowercase letters, numbers and single hyphens, "
                            "and at most " + str(MAX_NAME) + " letters.")
    if len(description) > MAX_DESCRIPTION:
        problems.append(name + ": the description is longer than " + str(MAX_DESCRIPTION) + " letters.")

    return {
        "name": name,
        "description": " ".join(description.split()),
        "body": body,
        "compatibility": str(fields.get("compatibility") or "").strip(),
        "home": home,
        "files": extra_files(home),
    }, problems


def find(folders=None):
    """Every skill in the given folders. Returns (skills in name order, problems)."""
    found, problems = {}, []
    for folder in FOLDERS if folders is None else folders:
        if not os.path.isdir(folder):
            continue
        for entry in sorted(os.listdir(folder)):
            home = os.path.join(folder, entry)
            if entry.startswith(".") or not os.path.isfile(os.path.join(home, CARD)):
                continue
            skill, trouble = read_card(home)
            problems += trouble
            if skill is None:
                continue
            if skill["name"] in found:
                problems.append(skill["name"] + ": there are two skills with this name. The one in "
                                + found[skill["name"]]["home"] + " is used.")
                continue
            found[skill["name"]] = skill
    return [found[name] for name in sorted(found)], problems


def tool_definitions(found):
    """What the model is told about the skills: a tool to ask for one, and the list of them.

    With no skills there is no tool at all, because a tool with nothing to offer would only confuse.
    The list sits in the tool's description, which is fixed from the moment the bot starts.
    """
    if not found:
        return []
    catalog = "\n".join("- " + skill["name"] + ": " + skill["description"] for skill in found)
    tools = [{
        "name": "activate_skill",
        "description": (
            "Load the full instructions for one skill. Skills are how-to cards, written by the "
            "family, for particular jobs. When a request matches a skill's description below, "
            "call this with the skill's name before you answer, then follow what it says. "
            "Your standing instructions still apply while you follow a skill.\n\n"
            "The skills:\n" + catalog
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "name": {
                    "type": "string",
                    "enum": [skill["name"] for skill in found],
                    "description": "The skill's name, exactly as listed.",
                },
            },
            "required": ["name"],
        },
    }]
    if any(skill["files"] for skill in found):
        tools.append({
            "name": "read_skill_file",
            "description": (
                "Read one of the extra files that came with a skill, such as a reference list. "
                "Use it only for a file that the skill's instructions point you to, after you "
                "have loaded that skill. Scripts can be read but cannot be run here."
            ),
            "input_schema": {
                "type": "object",
                "properties": {
                    "skill": {"type": "string", "description": "The skill's name."},
                    "path": {
                        "type": "string",
                        "description": "The file, as listed with the skill. For example 'references/dishes.md'.",
                    },
                },
                "required": ["skill", "path"],
            },
        })
    return tools


def one(name, folders=None):
    """Find one skill by name, or explain which ones exist."""
    found, _ = find(folders)
    for skill in found:
        if skill["name"] == name:
            return skill
    raise ValueError("no skill called '" + str(name) + "'. The skills are: "
                     + (", ".join(skill["name"] for skill in found) or "none") + ".")


def activate(name, folders=None):
    """The full card for one skill, as the model is handed it."""
    skill = one(name, folders)
    words = '<skill_content name="' + skill["name"] + '">\n' + skill["body"] + "\n"
    if skill["compatibility"]:
        words += "\nWhat this skill says it needs: " + skill["compatibility"] + "\n"
    if skill["files"]:
        words += (
            "\nFiles that come with this skill. Read one with read_skill_file only when the "
            "instructions above point to it. Scripts cannot be run here.\n<skill_resources>\n"
            + "".join("  <file>" + path + "</file>\n" for path in skill["files"])
            + "</skill_resources>\n"
        )
    return words + "</skill_content>"


def read_file(name, path, folders=None):
    """The words of one extra file from a skill's folder, and never from anywhere else."""
    skill = one(name, folders)
    home = os.path.realpath(skill["home"])
    # realpath follows '..' and shortcuts, so a path cannot wander out of the folder.
    wanted = os.path.realpath(os.path.join(home, str(path)))
    if os.path.commonpath([home, wanted]) != home:
        raise ValueError("that file is outside the skill's own folder, so it cannot be read.")
    if not os.path.isfile(wanted):
        raise ValueError("no file called '" + str(path) + "' in that skill. Its files are: "
                         + (", ".join(skill["files"]) or "none") + ".")
    try:
        with open(wanted, encoding="utf-8") as f:
            words = f.read(MAX_FILE_LETTERS + 1)
    except UnicodeDecodeError:
        raise ValueError("that file is not text, so it cannot be read here.")
    if len(words) > MAX_FILE_LETTERS:
        words = words[:MAX_FILE_LETTERS] + "\n(The file is longer than this and was cut short.)"
    return words


def main():
    """Print the skills the bot would find, and anything wrong with them."""
    found, problems = find()
    if not found:
        print("No skills found. Put a folder holding a SKILL.md file inside:", FOLDERS[0])
    for skill in found:
        print(skill["name"])
        print("  When:", skill["description"])
        print("  Steps:", len(skill["body"].splitlines()), "lines.",
              "Extra files: " + (", ".join(skill["files"]) or "none"))
    for problem in problems:
        print("Problem:", problem)


if __name__ == "__main__":
    main()
