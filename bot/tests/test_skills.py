"""Automatic checks for skills: how-to cards the bot reads only when a job calls for one.

The cards follow the open Agent Skills format (agentskills.io): a folder holding a
file named SKILL.md, which starts with a name and a description between two '---' lines.
"""

import pytest

import skills


def make_skill(root, folder, top, body="Do the job step by step.", files=None):
    """Write one skill folder into a throwaway skills folder."""
    home = root / folder
    home.mkdir(parents=True)
    (home / "SKILL.md").write_text("---\n" + top + "\n---\n\n" + body + "\n")
    for path, words in (files or {}).items():
        (home / path).parent.mkdir(parents=True, exist_ok=True)
        (home / path).write_text(words)
    return home


def names(found):
    return [skill["name"] for skill in found]


# --- Finding the cards ---


def test_a_folder_with_a_skill_file_is_found(tmp_path):
    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals. Use for menus.", "Step one.")
    found, problems = skills.find([str(tmp_path)])
    assert problems == []
    assert found[0]["name"] == "meal-plan"
    assert found[0]["description"] == "Plan meals. Use for menus."
    assert found[0]["body"] == "Step one."


def test_other_files_and_folders_are_ignored(tmp_path):
    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.")
    (tmp_path / "README.md").write_text("not a skill")
    (tmp_path / "empty-folder").mkdir()
    found, problems = skills.find([str(tmp_path)])
    assert names(found) == ["meal-plan"] and problems == []


def test_no_skills_folder_means_no_skills(tmp_path):
    assert skills.find([str(tmp_path / "missing")]) == ([], [])


def test_the_optional_fields_of_the_standard_are_accepted(tmp_path):
    make_skill(tmp_path, "pdf-help", (
        "name: pdf-help\ndescription: Help with PDFs.\nlicense: Apache-2.0\n"
        "compatibility: Needs a way to open files.\n"
        'metadata:\n  author: someone\n  version: "1.0"\nallowed-tools: Read'
    ))
    found, problems = skills.find([str(tmp_path)])
    assert problems == []
    assert found[0]["compatibility"] == "Needs a way to open files."


def test_a_description_with_a_colon_in_it_still_loads(tmp_path):
    # Not strictly valid, but cards written for other programs often look like this.
    make_skill(tmp_path, "pdf-help", "name: pdf-help\ndescription: Use this when: the family asks about PDFs")
    found, _ = skills.find([str(tmp_path)])
    assert found[0]["description"] == "Use this when: the family asks about PDFs"


def test_a_card_with_no_description_is_skipped_with_a_reason(tmp_path):
    make_skill(tmp_path, "mystery", "name: mystery")
    found, problems = skills.find([str(tmp_path)])
    assert found == []
    assert "mystery" in problems[0] and "description" in problems[0]


def test_a_card_that_cannot_be_read_is_skipped_with_a_reason(tmp_path):
    (tmp_path / "broken").mkdir()
    (tmp_path / "broken" / "SKILL.md").write_text("just some words, no top part")
    make_skill(tmp_path, "tangled", "name: [tangled\ndescription: {oops")
    found, problems = skills.find([str(tmp_path)])
    assert found == []
    assert len(problems) == 2


def test_a_name_that_breaks_the_rules_is_a_warning_not_a_stop(tmp_path):
    # The standard says: lowercase letters, numbers and single hyphens, same as the folder.
    make_skill(tmp_path, "meal-plan", "name: Meal_Plan\ndescription: Plan meals.")
    found, problems = skills.find([str(tmp_path)])
    assert names(found) == ["Meal_Plan"]
    assert any("folder" in problem for problem in problems)
    assert any("lowercase" in problem for problem in problems)


def test_a_missing_name_falls_back_to_the_folder_name(tmp_path):
    make_skill(tmp_path, "meal-plan", "description: Plan meals.")
    found, problems = skills.find([str(tmp_path)])
    assert names(found) == ["meal-plan"] and len(problems) == 1


def test_two_cards_with_one_name_keeps_the_first_and_says_so(tmp_path):
    make_skill(tmp_path / "ours", "meal-plan", "name: meal-plan\ndescription: Ours.")
    make_skill(tmp_path / "shared", "meal-plan", "name: meal-plan\ndescription: Theirs.")
    found, problems = skills.find([str(tmp_path / "ours"), str(tmp_path / "shared")])
    assert [skill["description"] for skill in found] == ["Ours."]
    assert "meal-plan" in problems[0]


# --- Telling the model which cards exist ---


def test_with_no_skills_the_model_is_offered_no_skill_tool():
    assert skills.tool_definitions([]) == []


def test_the_model_sees_only_names_and_descriptions(tmp_path):
    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.", "SECRET STEPS")
    make_skill(tmp_path, "bills", "name: bills\ndescription: Go over the bills.")
    found, _ = skills.find([str(tmp_path)])
    tools = skills.tool_definitions(found)
    assert [tool["name"] for tool in tools] == ["activate_skill"]
    shown = tools[0]["description"]
    assert "meal-plan: Plan meals." in shown and "bills: Go over the bills." in shown
    assert "SECRET STEPS" not in shown
    # The model can only ask for a card that exists.
    assert tools[0]["input_schema"]["properties"]["name"]["enum"] == ["bills", "meal-plan"]


def test_the_file_reading_tool_is_offered_only_when_a_card_has_extra_files(tmp_path):
    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.",
               files={"references/dishes.md": "dal, khichdi"})
    found, _ = skills.find([str(tmp_path)])
    assert [tool["name"] for tool in skills.tool_definitions(found)] == ["activate_skill", "read_skill_file"]


# --- Handing over one card ---


def test_activating_hands_over_the_steps_without_the_top_part(tmp_path):
    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.", "Step one.\nStep two.")
    words = skills.activate("meal-plan", [str(tmp_path)])
    assert words.startswith('<skill_content name="meal-plan">') and words.endswith("</skill_content>")
    assert "Step one.\nStep two." in words
    assert "description:" not in words


def test_activating_lists_the_extra_files_without_opening_them(tmp_path):
    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.",
               files={"references/dishes.md": "dal, khichdi", "scripts/count.py": "print(1)"})
    words = skills.activate("meal-plan", [str(tmp_path)])
    assert "<file>references/dishes.md</file>" in words and "<file>scripts/count.py</file>" in words
    assert "khichdi" not in words


def test_activating_passes_on_what_the_card_says_it_needs(tmp_path):
    make_skill(tmp_path, "pdf-help", "name: pdf-help\ndescription: PDFs.\ncompatibility: Needs to run scripts.")
    assert "Needs to run scripts." in skills.activate("pdf-help", [str(tmp_path)])


def test_asking_for_a_card_that_does_not_exist_names_the_real_ones(tmp_path):
    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.")
    with pytest.raises(ValueError, match="meal-plan"):
        skills.activate("trip-plan", [str(tmp_path)])


# --- Reading a card's extra files ---


def test_an_extra_file_can_be_read(tmp_path):
    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.",
               files={"references/dishes.md": "dal, khichdi"})
    assert skills.read_file("meal-plan", "references/dishes.md", [str(tmp_path)]) == "dal, khichdi"


def test_nothing_outside_the_cards_own_folder_can_be_read(tmp_path):
    make_skill(tmp_path / "skills", "meal-plan", "name: meal-plan\ndescription: Plan meals.")
    (tmp_path / "secret.txt").write_text("the keys")
    for path in ["../../secret.txt", str(tmp_path / "secret.txt"), "references/../../../secret.txt"]:
        with pytest.raises(ValueError, match="outside"):
            skills.read_file("meal-plan", path, [str(tmp_path / "skills")])


def test_a_shortcut_inside_the_folder_cannot_lead_outside_it(tmp_path):
    home = make_skill(tmp_path / "skills", "meal-plan", "name: meal-plan\ndescription: Plan meals.")
    (tmp_path / "secret.txt").write_text("the keys")
    (home / "shortcut.txt").symlink_to(tmp_path / "secret.txt")
    with pytest.raises(ValueError, match="outside"):
        skills.read_file("meal-plan", "shortcut.txt", [str(tmp_path / "skills")])


def test_a_missing_file_or_one_that_is_not_text_gives_a_plain_reason(tmp_path):
    home = make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.")
    (home / "photo.png").write_bytes(b"\x89PNG\xff\xfe\x00")
    with pytest.raises(ValueError, match="no file"):
        skills.read_file("meal-plan", "nope.md", [str(tmp_path)])
    with pytest.raises(ValueError, match="not text"):
        skills.read_file("meal-plan", "photo.png", [str(tmp_path)])


def test_a_very_long_file_is_cut_short_and_says_so(tmp_path):
    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.",
               files={"big.md": "x" * (skills.MAX_FILE_LETTERS + 500)})
    words = skills.read_file("meal-plan", "big.md", [str(tmp_path)])
    assert len(words) < skills.MAX_FILE_LETTERS + 200 and "cut short" in words


# --- Joined to the bot ---


def test_the_model_can_reach_a_skill_through_the_tools(tmp_path, monkeypatch):
    from tools import run_tool

    make_skill(tmp_path, "meal-plan", "name: meal-plan\ndescription: Plan meals.", "Step one.",
               files={"references/dishes.md": "dal, khichdi"})
    monkeypatch.setattr(skills, "FOLDERS", [str(tmp_path)])
    assert "Step one." in run_tool("activate_skill", {"name": "meal-plan"})
    assert run_tool("read_skill_file", {"skill": "meal-plan", "path": "references/dishes.md"}) == "dal, khichdi"


def test_the_skill_tools_sit_with_the_other_tools_and_web_search_stays_last():
    import tools

    assert "activate_skill" in {tool["name"] for tool in tools.TOOLS}
    assert tools.TOOLS[-1]["type"].startswith("web_search")


def test_reading_a_skill_does_not_lock_the_family_notes(tmp_list, tmp_path, monkeypatch):
    # A card is written by the family's own hand, unlike a web page. So the bot may
    # still save a note in the same turn.
    import memory
    from agent import reply
    from tests.test_agent import scripted, text, tool_calls
    from tools import TOOLS

    make_skill(tmp_path / "s", "meal-plan", "name: meal-plan\ndescription: Plan meals.")
    monkeypatch.setattr(skills, "FOLDERS", [str(tmp_path / "s")])
    messages = [{"role": "user", "content": "Asha: plan the week, and Ravi avoids garlic"}]
    reply(messages, tools=TOOLS, ask=scripted([
        tool_calls(("activate_skill", {"name": "meal-plan"})),
        tool_calls(("remember", {"fact": "Ravi: avoids garlic."})),
        text("Planned."),
    ]))
    assert memory.notes() == ["Ravi: avoids garlic."]


def test_the_unattended_check_in_is_not_offered_skills():
    import review

    assert not {"activate_skill", "read_skill_file"} & {tool["name"] for tool in review.CHECK_IN_TOOLS}


# --- The cards that ship with the bot ---


def test_the_bots_own_skills_follow_the_standard_exactly():
    found, problems = skills.find()
    assert problems == []
    assert "weekly-meal-plan" in names(found)
    for skill in found:
        assert skills.NAME_SHAPE.fullmatch(skill["name"]) and len(skill["name"]) <= 64
        assert 1 <= len(skill["description"]) <= 1024
        assert len(skill["body"].splitlines()) < 500
