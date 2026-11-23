# About the family Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grown-ups can see, add, change and delete what Buddy remembers about each family member, from Me → About the family, and Buddy uses those facts on its next message.

**Architecture:** Buddy's facts move from `memory.md` (plain lines) to `memory.json` (a list of facts, each with a tag, person, kind and text). `bot/memory.py` owns the file; Buddy's `remember`/`forget` tools and the private door (`web_door.py`) both go through it. The server passes grown-up requests through to the door; the app shows one card per person.

**Tech Stack:** Python (bot, pytest), Hono + TypeScript (server, vitest), Expo / React Native web (app).

**Spec:** `docs/superpowers/specs/2026-11-24-about-the-family-design.md`
## Global Constraints
- Kinds are exactly `health`, `food`, `likes`, `other`; shown as "Health", "Food", "Likes and dislikes", "Other".
  
- Person is a name string, or exactly `"Whole family"`.
  
- At most 80 facts; at most 200 letters per fact text; person at most 40 letters.
  
- `by` is `"buddy"` or `"grown-up"`; `at` is local ISO time to the second.
  
- All saves through `store.py`; one `threading.Lock` around every read-change-save in `memory.py`.
  
- Kids never get the facts: no kid route on the server, and `briefing(with_notes=False)` stays for kids.
  
- `remember`/`forget` stay locked after outside text (`NOTE_TOOLS` unchanged by name).
  
- Never commit data files (`memory.json`, `memory.md`, `memory.md.old`).
  
- Don't touch file-sending / outbox-attachment code (another session's work).
  
## Review Focus
- Buddy and a grown-up change different facts at the same moment → both changes survive (lock test in Task 1).
  
- Editing or deleting a tag that no longer exists (deleted on another phone) → door answers 404 with a plain message; app shows it and reloads (Task 3, Task 5).
  
- Old `memory.md` with lines like "Family of 4: Akhilesh, Priya" → goes to "Family of 4" as a person; acceptable, grown-ups can move it (Task 1 test pins the rule so it's deliberate).
  
- Empty text or unknown kind from the app → 400 with a plain message, nothing saved (Task 3).
  
- A kid on the family iPad calls `/api/notes` → refused (Task 4).
  

* * *
### Task 1: The facts file (`bot/memory.py`)
**Files:**

- Modify: `bot/memory.py` (rewrite), `bot/conftest.py:45`
  
- Test: `bot/tests/test_memory.py` (rewrite for the new shape; keep the briefing tests' intent)
  

**Interfaces:**

- [ ] 
  
  Produces:
  
  - `MEMORY_FILE = paths.data("memory.json")`, `OLD_FILE = paths.data("memory.md")`
    
  - `KINDS = {"health": "Health", "food": "Food", "likes": "Likes and dislikes", "other": "Other"}`, `EVERYONE = "Whole family"`, `MAX_FACTS = 80`, `MAX_LETTERS = 200`
    
  - `facts() -> list[dict]` (moves `memory.md` over first if needed)
    
  - `add(person, kind, text, by) -> dict` and `edit(fact_id, changes: dict, by) -> dict` and `remove(fact_id) -> dict` — raise `ValueError(plain sentence)` on bad input / full / not found (`"no such fact"`)
    
  - `remember(person, kind, text, replaces=None) -> str` and `forget(fact_id) -> str` — sentences for the model, built on the three above with `by="buddy"`
    
  - `as_text() -> str` — grouped by person, each line `- [<id>] <Kind label>: <text>`; empty string when none
    
  
- [ ] 
  
  **Step 1: Write failing tests** in `bot/tests/test_memory.py`:
  
  - `test_no_file_means_no_facts`: `memory.facts() == []` and `"Family notes: none saved yet." in shown()`.
    
  - `test_add_then_listed`: `add("Dadi","health","Diabetic.","grown-up")` returns a dict with 6-char `id`, `by=="grown-up"`; `facts()` has it.
    
  - `test_add_rejects_bad_input`: empty text, unknown kind `"mood"`, text of 201 letters → `ValueError`; nothing saved.
    
  - `test_full_at_80`: after 80 adds, the 81st raises `ValueError` mentioning `"80"`.
    
  - `test_edit_changes_only_given_fields_and_marks_by`, `test_edit_and_remove_unknown_id_raise`.
    
  - `test_remember_replaces_by_tag`: `remember("Aarav","food","Likes dal",replaces=<id>)` swaps that fact's text, keeps the id; unknown tag → sentence starting `"No fact has the tag"` that lists current tags.
    
  - `test_forget_by_tag`.
    
  - `test_old_notes_move_over_once`: write `memory.md` with `"Dadi: diabetic.\nWe eat at 8.\nFamily of 4: A, B\n"` → facts are `("Dadi","other","diabetic.")`, `("Whole family","other","We eat at 8.")`, `("Family of 4","other","A, B")`; `memory.md` gone, `memory.md.old` exists; a second `facts()` call doesn't duplicate.
    
  - `test_the_model_is_shown_facts_grouped`: after two adds, `shown()` contains `"Dadi\n- ["` and `"] Health: Diabetic."`.
    
  - Keep `test_the_standing_instructions_never_change` and the "only re-shown when changed" test, adapted.
    
  - `test_two_writers_at_once_both_survive`: 20 threads each `add(...)` → 20 facts.
    
  
- [ ] 
  
  **Step 2:** Run `cd bot && .venv/bin/python -m pytest -q tests/test_memory.py` → FAIL.
  
- [ ] 
  
  **Step 3:** Rewrite `bot/memory.py` to the interfaces above. Ids: `uuid.uuid4().hex[:6]`, regenerated if taken. Move-over rule: line (dash stripped) matching `^([^:]{1,25}):\s*(.+)$` with ≤3 words before the colon → that person; else `"Whole family"`; rename with `os.replace(OLD_FILE, OLD_FILE + ".old")`. Update `conftest.py` to patch both `MEMORY_FILE` (`memory.json`) and `OLD_FILE` (`memory.md`) into `tmp_path`.
  
- [ ] 
  
  **Step 4:** Run the file's tests → PASS.
  
- [ ] 
  
  **Step 5:** Commit `bot/memory.py bot/conftest.py bot/tests/test_memory.py` — "Buddy's facts: one file with a tag, person and kind per fact".
  
### Task 2: Buddy's tools and what it's told
**Files:**

- Modify: `bot/tools.py:326-360` (tool schemas), `bot/tools.py:662-665` (run_tool), `bot/model.py` (only if the label/box wording needs the grouped form; keep `NOTES_LABEL`)
  
- Test: `bot/tests/test_memory.py` (tool section), `bot/tests/test_agent.py` if it calls `remember` with old inputs
  

**Interfaces:**

- [ ] 
  
  Consumes: `memory.remember(person, kind, text, replaces)`, `memory.forget(fact_id)`.
  
- [ ] 
  
  Produces: tool `remember` with required `person`, `kind` (enum of the 4), `fact`; optional `replaces` (a tag like `a1b2c3`). Tool `forget` with required `tag`.
  
- [ ] 
  
  **Step 1: Failing tests:** `run_tool("remember", {"person":"Dadi","kind":"health","fact":"Diabetic."}, {})` returns `"Remembered"`-starting sentence and the fact is saved with `by=="buddy"`; `run_tool("forget", {"tag": id}, {})` removes it; the schema's `kind` enum equals `list(memory.KINDS)`; a kid context still can't use `remember` (existing KID_TOOLS guard — assert the refusal sentence).
  
- [ ] 
  
  **Step 2:** Run → FAIL.
  
- [ ] 
  
  **Step 3:** Update schemas (description says: pick the person the fact is about, or "Whole family"; pick the kind; `replaces` is the tag shown in square brackets in your notes) and `run_tool`. Grep `bot/` for other `remember`/`forget` callers (lessons, skills, tests) and update.
  
- [ ] 
  
  **Step 4:** Run `cd bot && .venv/bin/python -m pytest -q` → all PASS.
  
- [ ] 
  
  **Step 5:** Commit — "Buddy saves facts with a person and kind, and points at them by tag".
  
### Task 3: The private door routes
**Files:**

- Modify: `bot/web_door.py:127-128` (GET), `do_POST` (new routes)
  
- Test: `bot/tests/test_web_door.py` (or new `bot/tests/test_web_door_notes.py` using the same `door` fixture)
  

**Interfaces:**

- [ ] 
  
  Consumes: `memory.facts/add/edit/remove`.
  
- [ ] 
  
  Produces (all need `X-Worker-Secret`):
  
  - `GET /notes` → `200 {"facts": [...]}`
    
  - `POST /notes` body `{person, kind, text}` → `200 {"fact": {...}}` (by `grown-up`); `ValueError` → `400 {"error": msg}`
    
  - `POST /notes/<id>/edit` body `{person?, kind?, text?}` → `200 {"fact"}`; unknown → `404 {"error": "That fact is gone. It may have been deleted on another phone."}`; bad → 400
    
  - `POST /notes/<id>/remove` → `200 {"ok": true}`; unknown → 404 same message
    
  
- [ ] 
  
  **Step 1: Failing tests:** add → list shows it; edit changes text and sets `by=="grown-up"`; remove; unknown id edit/remove → 404 with that message; empty text and `kind:"mood"` → 400; no secret → 401.
  
- [ ] 
  
  **Step 2:** Run → FAIL. **Step 3:** Implement (id must match `^[0-9a-f]{6}$`, else 404). **Step 4:** Run full bot tests → PASS.
  
- [ ] 
  
  **Step 5:** Commit — "Private door: read, add, change and delete Buddy's facts".
  
### Task 4: Server routes (grown-ups only)
**Files:**

- Modify: `server/src/app.ts:1033-1040` (replace `/api/notes`), `server/test/helpers.ts` (fake bot: `notes` becomes `facts: any[]`, handle the 4 door routes like `/people`)
  
- Test: new `server/test/notes.test.ts`
  

**Interfaces:**

- [ ] 
  
  Consumes: door routes from Task 3.
  
- [ ] 
  
  Produces: `GET /api/notes` → `{facts}`; `POST /api/notes`; `POST /api/notes/:id/edit`; `POST /api/notes/:id/remove`. Each: `whoIs(c)` or 401 `"Please sign in."`; pass through with `viaBot` (keeps the door's status and error); `:id` through `safeId`.
  
- [ ] 
  
  **Step 1: Failing tests:** admin adds/edits/removes and the fake bot sees the bodies; a second grown-up (`joinAs`) can edit too; signed-out → 401; kid iPad session (like `kidIpad()` in `food.test.ts`) → 401 on all four; door's 404 comes through as 404.
  
- [ ] 
  
  **Step 2:** `cd server && npm test` → FAIL. **Step 3:** Implement. **Step 4:** `npm test` → all PASS.
  
- [ ] 
  
  **Step 5:** Commit — "Server: grown-ups can read and change Buddy's facts".
  
### Task 5: The app screen
**Files:**

- Create: `app/src/app/family-facts.tsx` (the screen); Delete: `app/src/app/notes.tsx`
  
- Modify: `app/src/lib/api.ts:143` (types + 4 calls), `app/src/app/(tabs)/me.tsx` (move row up into the family section as "About the family" → `/family-facts`; remove old row)
  

**Interfaces:**

- [ ] 
  
  Produces in `api.ts`: `type Fact = { id: string; person: string; kind: "health"|"food"|"likes"|"other"; text: string; by: "buddy"|"grown-up"; at: string }`; `facts()`, `addFact({person,kind,text})`, `editFact(id, changes)`, `removeFact(id)`.
  
- [ ] 
  
  Person choices: `api.family()` names + `api.people()` names + `"Whole family"` + any person already on a fact; de-duplicated, case-insensitive.
  
- [ ] 
  
  **Step 1:** Build the screen: title "About the family"; line "Buddy adds to this as it learns from chats. Your changes are what Buddy uses."; one card per person (people with facts, "Whole family" last), kind sub-headings in the order Health, Food, Likes and dislikes, Other; a small "Buddy" tag when `by==="buddy"`; tap a fact → inline form (text field, person choice chips, kind chips, Save / Delete / Cancel); "+ Add a fact" opens the same form empty. After any error, show it with `ErrorText` and reload the list. Follow the look of `logins.tsx` and Me's add-a-child form.
  
- [ ] 
  
  **Step 2:** `cd app && npx tsc --noEmit` → no errors.
  
- [ ] 
  
  **Step 3:** Run the app locally against a local server + bot; check: list shows, add, edit, delete, kid iPad has no way in.
  
- [ ] 
  
  **Step 4:** Commit — "App: About the family on the Me tab".
  
### Task 6: End-to-end check
- [ ] 
  
  **Step 1:** `cd bot && .venv/bin/python -m pytest -q` and `cd server && npm test` → all PASS.
  
- [ ] 
  
  **Step 2:** With the real model locally: add "Aarav — Food — Allergic to peanuts" in the app, ask Buddy in Chat "what snack should I pack for Aarav?" → answer avoids peanuts. Change it to "Allergic to cashews" → next answer reflects cashews.
  
- [ ] 
  
  **Step 3:** Ask Buddy in Chat to remember a new fact → it appears in the app with the Buddy tag.
  
- [ ] 
  
  **Step 4:** Make sure no data files are staged (`git status`), push the branch, open a PR.

---
comments:
  c1:
    body: do you think we have one file for the family where we tracks everyones
      preferences, details and choice?
    by: user
    at: 2026-11-23T22:45:41.622Z
  c2:
    body: "Yes, that's the plan: one file, memory.json, for the whole family.
      Every fact sits in it with a label saying who it's about (Dadi, Aarav,
      or Whole family) and what kind it is (Health, Food, Likes and dislikes,
      Other). The app reads that one file and splits it into a card per
      person. Buddy reads the same file before every message. So there's
      one place, and the app and Buddy always agree. If you meant one file
      per person instead, say so. I'd keep one, because it's simpler and
      Buddy needs everyone's facts at once anyway (for example, when
      planning a meal for the whole family)."
    by: AI
    at: "2026-11-24T10:30:00.000Z"
    re: c1
