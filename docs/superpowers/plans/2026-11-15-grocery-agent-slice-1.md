# Grocery list agent, slice 1: lesson plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task, in this session, with Akhilesh. Steps use checkbox (`- [ ]`) syntax for tracking. This is a teaching build: never start a lesson before Akhilesh has explained the previous one back.

**Goal:** A terminal chat program that keeps one grocery list correct, built so Akhilesh can explain every line.

**How it is built:** Four small Python files. One talks to the model, one keeps the list, one describes the tools, one runs the loop. Lessons 1 to 3 are tiny practice scripts; lessons 4 and 5 build the real thing; lesson 6 compares it with Hermes.

**What we use:** Python 3.14 (already on the laptop), the official `anthropic` library (Anthropic's code for calling Claude), `python-dotenv` (reads the `.env` file), `pytest` (runs our checks).

**Design:** `docs/superpowers/specs/2026-11-15-grocery-agent-slice-1-design.md`

## Rules for the whole build

- Each lesson goes: diagram, then code, then Akhilesh runs it, then Akhilesh explains it back.
- Plain words in every explanation. A technical term gets explained in the same sentence.
- Model: `claude-opus-5-5`, `max_tokens=16000` (the most text one reply may contain).
- All code that talks to the model lives in `model.py` and nowhere else.
- The API key lives only in `.env`. Claude never reads, prints or types it.
- No WhatsApp, photos, voice, reminders, Sheets, mobile app or remote computer.
- No saving to git unless Akhilesh asks.

## Claude's calls

- **Refusal fallbacks are off.** Claude's API can retry on another model if the first one declines a request. A grocery list will not trigger that, and it adds lines that are hard to explain. We handle a decline with a plain message instead.
- **Practice scripts are kept** in `lessons/` so Akhilesh can reread them later.

## Things most likely to go wrong for a real person

Each has a check in the lesson that owns the code.

1. Same item typed differently ("Milk", "milk ", "MILK") should count as one item. Lesson 4.
2. Removing something that is not on the list should say so, not crash. Lesson 4.
3. A missing or damaged `groceries.json` should start an empty list, not crash. Lesson 4.
4. A missing API key should print a plain message telling Akhilesh what to do. Lesson 1.
5. One message that needs two actions ("out of milk, and we bought the eggs") should do both. Lesson 5.

## The files

| File | Its one job |
|---|---|
| `model.py` | Send messages to Claude, return the reply |
| `grocery.py` | Keep the list and save it to `groceries.json` |
| `tools.py` | Describe the three tools to the model; run the one it asks for |
| `agent.py` | The loop, plus the terminal chat |
| `lessons/01_hello.py`, `02_one_tool.py`, `03_loop.py` | Practice scripts |
| `tests/test_grocery.py`, `tests/test_agent.py` | Automatic checks |

---

### Lesson 0: Set up

**Files:** Create `requirements.txt`.

- [ ] **Step 1:** Akhilesh creates an API key in the Claude Console, adds a few dollars of credit, and pastes the key into `.env` after `ANTHROPIC_API_KEY=`.
- [ ] **Step 2:** Write `requirements.txt` with three lines: `anthropic`, `python-dotenv`, `pytest`.
- [ ] **Step 3:** Create a private Python workspace and install: `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`. Expected: ends with "Successfully installed".

### Lesson 1: One message, one reply

**Files:** Create `model.py`, `lessons/01_hello.py`.

**Produces:** `ask_model(messages: list, tools: list | None = None) -> anthropic.types.Message` in `model.py`. It loads `.env`, creates `anthropic.Anthropic()`, and calls `client.messages.create` with the model and `max_tokens` above, a `SYSTEM_PROMPT` constant, and the given messages and tools. If `ANTHROPIC_API_KEY` is empty it stops with: `No API key found. Paste your key into the .env file after ANTHROPIC_API_KEY=`.

- [ ] **Step 1:** Diagram: you, your program, the model. No tools yet.
- [ ] **Step 2:** Write `model.py` as described.
- [ ] **Step 3:** Write `lessons/01_hello.py`: sends `[{"role": "user", "content": "Say hello in five words."}]` through `ask_model` and prints every text block of the reply.
- [ ] **Step 4:** Akhilesh runs `.venv/bin/python lessons/01_hello.py`. Expected: a short greeting.
- [ ] **Step 5:** Check the missing-key message: run once with `ANTHROPIC_API_KEY= .venv/bin/python lessons/01_hello.py`. Expected: the plain message above, no long error.
- [ ] **Step 6:** Akhilesh explains back: what is a message, what is a role, what came back.

### Lesson 2: The model asks for a tool

**Files:** Create `lessons/02_one_tool.py`.

- [ ] **Step 1:** Diagram: the model does not run anything. It only asks.
- [ ] **Step 2:** Write the script: defines one tool, `add_items` (description: "Add one or more items to the family grocery list. Use when someone says they are out of something or need to buy it."; input: `items`, a list of strings), sends "we're out of milk and eggs" with that tool, then prints `response.stop_reason` and each block's `type`, and for `tool_use` blocks the `name` and `input`.
- [ ] **Step 3:** Akhilesh runs it. Expected: `stop_reason` is `tool_use`, and a block shows `add_items` with `{"items": ["milk", "eggs"]}`. Nothing was added anywhere yet.
- [ ] **Step 4:** Akhilesh explains back: who decided to call the tool, and why nothing happened.

### Lesson 3: Close the loop

**Files:** Create `lessons/03_loop.py`.

- [ ] **Step 1:** Diagram: the full loop, with the tool result travelling back.
- [ ] **Step 2:** Write the script with a list kept only in memory (`shopping = []`). The loop: call `ask_model`; add the reply to `messages` as `{"role": "assistant", "content": response.content}`; if `stop_reason` is not `tool_use`, print the text and stop; otherwise run each `tool_use` block, collect one `{"type": "tool_result", "tool_use_id": block.id, "content": result}` per block, send them all back in a single `user` message, and go round again. Print a line each time round so the loop is visible.
- [ ] **Step 3:** Akhilesh runs it. Expected: "Round 1: model asked for add_items", "Round 2: model replied", then a sentence confirming milk and eggs.
- [ ] **Step 4:** Akhilesh explains back: why there are two calls to the model for one message.

### Lesson 4: The real list, saved to a file

**Files:** Create `grocery.py`, `tools.py`, `tests/test_grocery.py`.

**Produces, in `grocery.py`:**
- `LIST_FILE = "groceries.json"` (a module-level name so checks can point it at a temporary file)
- `load_list() -> list[str]` returns `[]` if the file is missing or unreadable
- `add_items(items: list[str]) -> str`, `remove_items(items: list[str]) -> str`, `show_list() -> str`
- Items are stored trimmed and lowercase. Each function returns a plain sentence the model can read, such as `Added: milk, eggs. Already on the list: rice.` or `Removed: milk. Not on the list: bread.` or `The list is empty.`

**Produces, in `tools.py`:**
- `TOOLS`: the three tool descriptions (`add_items`, `remove_items`, `show_list`)
- `run_tool(name: str, tool_input: dict) -> str`; an unknown name returns `Error: no tool called <name>.`

- [ ] **Step 1:** Write the checks first, in `tests/test_grocery.py`, each using a temporary file:

```python
def test_add_then_show(tmp_list):
    grocery.add_items(["Milk", " eggs "])
    assert grocery.load_list() == ["milk", "eggs"]

def test_same_item_twice_is_stored_once(tmp_list):
    grocery.add_items(["milk"]); grocery.add_items(["MILK "])
    assert grocery.load_list() == ["milk"]

def test_remove_missing_item_does_not_crash(tmp_list):
    assert "Not on the list: bread" in grocery.remove_items(["bread"])

def test_list_survives_restart(tmp_list):
    grocery.add_items(["rice"])
    assert "rice" in grocery.show_list()   # reads from the file again

def test_damaged_file_starts_empty(tmp_list):
    tmp_list.write_text("not json{")
    assert grocery.load_list() == []

def test_unknown_tool_returns_error():
    assert tools.run_tool("fly", {}).startswith("Error")
```

- [ ] **Step 2:** Run `.venv/bin/pytest -q`. Expected: all fail, because the code does not exist yet.
- [ ] **Step 3:** Write `grocery.py` and `tools.py` to the descriptions above.
- [ ] **Step 4:** Run `.venv/bin/pytest -q`. Expected: `6 passed`.
- [ ] **Step 5:** Akhilesh explains back: what a check is for, and why the tools return sentences.

### Lesson 5: The real agent, and trying to break it

**Files:** Create `agent.py`, `tests/test_agent.py`.

**Uses:** `ask_model` from lesson 1; `TOOLS` and `run_tool` from lesson 4.

**Produces, in `agent.py`:**
- `reply(messages: list, ask=ask_model) -> str`: the lesson 3 loop using the real tools. It changes `messages` in place so the chat remembers earlier turns. A failing tool sends back a result with `"is_error": True`. If `stop_reason` is `refusal` it returns `I can't help with that one.`; if `max_tokens`, `That answer got cut off. Try asking again.` It stops after 10 rounds with `I got stuck. Try saying that a different way.`
- `main()`: reads a line, skips empty lines, quits on `quit`, prints the reply.
- `SYSTEM_PROMPT` (in `model.py`): tells the model it is a family grocery assistant, to always use the tools and never guess the list from memory, and to answer in one or two short sentences.

- [ ] **Step 1:** Write `tests/test_agent.py` with a pretend model (a small function that returns prepared replies, so checks cost nothing):

```python
def test_two_tool_calls_in_one_reply_both_run(tmp_list):
    fake = scripted([tool_calls(("add_items", {"items": ["milk"]}),
                                ("remove_items", {"items": ["eggs"]})),
                     text("Done.")])
    messages = [{"role": "user", "content": "out of milk, bought the eggs"}]
    assert agent.reply(messages, ask=fake) == "Done."
    assert len(messages[2]["content"]) == 2      # both results, one message

def test_loop_gives_up_after_10_rounds(tmp_list):
    fake = scripted([tool_calls(("show_list", {}))] * 50)
    assert "stuck" in agent.reply([{"role": "user", "content": "hi"}], ask=fake)
```

- [ ] **Step 2:** Run `.venv/bin/pytest -q`. Expected: the two new checks fail.
- [ ] **Step 3:** Write `agent.py` and the `SYSTEM_PROMPT`.
- [ ] **Step 4:** Run `.venv/bin/pytest -q`. Expected: `8 passed`.
- [ ] **Step 5:** Akhilesh runs `.venv/bin/python agent.py` and types the example chat from the design. Expected: it matches. Quit, start again, ask "what's on the list?". Expected: eggs is still there.
- [ ] **Step 6:** Akhilesh tries to break it with his own messages (suggestions: "do we need rice?", "clear everything", "add 2 kg onions", a message in Hindi). We write down what went wrong and fix it by improving the tool descriptions or the system prompt first, and code only if needed.
- [ ] **Step 7:** Akhilesh explains the whole program back, file by file.

### Lesson 6: Read the same loop in Hermes

No code.

- [ ] **Step 1:** Open Hermes's agent loop docs and `run_agent.py`. Find our four parts in theirs: the model call, the tool list, the tool runner, the loop.
- [ ] **Step 2:** List what Hermes adds around the loop (many model providers, memory, chat apps, scheduled jobs) and which of those our later slices need.
- [ ] **Step 3:** Look at Pi (pi.dev), a small ready-made agent loop with many model providers built in. Decide whether later slices keep our own loop or move onto Pi.
- [ ] **Step 4:** Akhilesh picks slice 2.

## Done means

All six lessons ticked, `8 passed`, the example chat works, and the list survives a restart.
