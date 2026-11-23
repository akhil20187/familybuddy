# Buddy bot

The family helper: its thinking, tools, lists, notes and reminders. Written in Python.

Always run it from inside this folder, because it keeps its data files next to its code:

```bash
cd bot
.venv/bin/python gateway.py      # Telegram (also opens the app door if WORKER_SECRET is set in .env)
.venv/bin/python web_door.py     # only the app door, without Telegram
.venv/bin/python -m pytest -q    # the automatic checks
```

## After moving the bot into this folder

The real data files used to sit at the top of the project. Move these from there into `bot/`:

`.env`, `.venv/`, `lists.json`, `memory.md`, `reminders.json`, `routines.json`, `state.json`,
`approvals.json`, `chats.db`, `gmail_client.json`, `gmail_token.json`, `outside/`
