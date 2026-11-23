# First Slice (private chats with Buddy) Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each family member signs in to a web app and chats privately with the existing Buddy bot.

**Architecture:**

- `bot/`: the existing Python bot, moved, plus a small private door (`web_door.py`).
  
- `server/`: TypeScript (Hono). It handles sign-in and invites, stores messages in Postgres, and calls the bot's door.
  
- `app/`: Expo, built for the web, talking only to `server/`.
  

**Tech Stack:**

- Bot: Python 3.14 (stdlib `http.server`).
  
- Server: Node 26, Hono, @hono/node-server, Drizzle ORM, postgres (the driver), Better Auth with the username plugin, vitest.
  
- App: Expo (latest SDK) with expo-router, TypeScript.
  

**Spec:** `docs/superpowers/specs/2026-11-23-first-slice-design.md`
## Global Constraints
- The bot, the server and the app each live in their own top-level folder: `bot/`, `server/` and `app/`. No code is shared between them except over HTTP.
  
- Telegram must keep working exactly as before. The bot's existing checks must not get worse than the baseline: 30 failed / 451 passed in the worktree, all failing only because `.venv` is missing there.
  
- No new Python add-ons. No host, database or auth service other than the owner's own Postgres.
  
- App screens use no web-only libraries. Platform-specific code goes in `*.web.ts` / `*.native.ts` pairs (parent plan, section 2.1).
  
- Sessions last 365 days and renew on use. Invites are single-use and expire after 7 days.
  
- The bot door listens on `127.0.0.1` only and refuses any request without the right `X-Worker-Secret`.
  
- No secret is ever sent to the app or written to a log.
  
- App text is plain English, using Look F colours: cream `#FBF9F4`, red `#C8392B`, ink `#1A1A1A`, Inter Tight.
  
## Review Focus
1. **A used or expired invite code** gets a plain "This invite has been used or has expired. Ask for a new one." No account is created.
  
2. **The bot is not running** when someone sends a message. Their message is kept and they see "Buddy isn't answering right now. Your message is saved; try again in a minute." Nothing crashes.
  
3. **Two people send at the same moment.** Each gets their own reply in their own chat, and nothing gets mixed up. The bot handles one message at a time behind a lock.
  
4. **A taken username** at join shows "That username is taken". The invite stays unused.
  
5. **A non-admin calls the invite endpoints** and gets 403.
  

* * *
### Task 1: Move the bot into `bot/`
**Files:**

- [ ] 
  
  Move (git mv): every bot file into `bot/`. That is every `*.py` at the root, `tests/`, `lessons/`, `skills/`, `requirements.txt`, `mcp.json` and `AGENTS.md`.
  
- [ ] 
  
  Stays at root: `docs/` and `.gitignore`.
  
- [ ] 
  
  Create: `bot/README.md` (how to run it from inside `bot/`).
  
- [ ] 
  
  **Step 1:** `git mv` the files listed above. Paths inside `mcp.json`, `conftest.py` and `model.py` are relative to the bot's own folder or to the working directory, so they need no edits. Running from `bot/` keeps them right.
  
- [ ] 
  
  **Step 2:** In the worktree only, link the owner's environment: `ln -s /Users/akhilesh/learn-building-personal-agent/.venv bot/.venv`. `.venv/` is already in `.gitignore`.
  
- [ ] 
  
  **Step 3:** Run `cd bot && .venv/bin/python -m pytest -q`. Expected: no new failures compared with the baseline. Ideally 481 passed now that `.venv` resolves.
  
- [ ] 
  
  **Step 4:** Write `bot/README.md`. It says to run the bot from inside `bot/`. It also says that the real data files in the main checkout (`lists.json`, `chats.db`, `memory.md`, `reminders.json`, `routines.json`, `state.json`, `approvals.json`, `.env`, `outside/`, `gmail_*.json`) must be moved into `bot/` after merging.
  
- [ ] 
  
  **Step 5:** Commit: "Move the bot into its own folder, bot/".
  
### Task 2: Route sending so app chats get an outbox
**Files:**

- Create: `bot/deliver.py`, `bot/tests/test_deliver.py`.
  
- Modify: `bot/reminders.py`, `bot/review.py` and `bot/routines.py` (import `send_message` from `deliver` instead of `telegram`), `bot/approvals.py:87` and `bot/tools.py:380,404`.
  

**Interfaces:**

- [ ] 
  
  Produces:
  
  - `deliver.is_app_chat(chat_id) -> bool`: true when `str(chat_id).startswith("app:")`.
    
  - `deliver.send_message(chat_id, text) -> None`: a Telegram chat goes to `telegram.send_message`; an app chat goes to `outbox.add`.
    
  - `deliver.outbox_since(after_id: int) -> list[dict]` returns items of the form `{"id": int, "chat_id": str, "text": str, "at": iso}`.
    
  - The outbox lives in a sqlite table `outbox` inside `chats.db`, reusing `chatlog.connect()`.
    
  
- [ ] 
  
  `approvals.ask(...)`: for an app chat it does not send buttons. It returns the text `"Steps that need a Yes are only available in Telegram for now."`, and the model sees that as the tool's result.
  
- [ ] 
  
  `phone_screenshot` (`tools.py`): for an app chat it returns `"Pictures can't be sent to the app yet."` instead of calling `send_photo`.
  
- [ ] 
  
  **Step 1: Failing tests** in `test_deliver.py`:
  
  - `test_app_chat_goes_to_outbox`: `send_message("app:u1", "hi")`, then `outbox_since(0)` returns one item with chat_id `app:u1` and text `hi`, and Telegram is not called (monkeypatched).
    
  - `test_telegram_chat_goes_to_telegram`: `send_message(12345, "hi")` calls the patched `telegram.send_message` once.
    
  - `test_outbox_since_skips_older`: the ids increase, and `outbox_since(first_id)` returns only later items.
    
  - `test_approval_in_app_chat_is_refused`: `approvals.ask({"chat_id": "app:u1", "sender": "Asha", "sender_id": "u1"}, "practice__pretend_order", {})` returns the Telegram-only text and calls no Telegram function.
    
  
- [ ] 
  
  **Step 2:** Run `pytest bot/tests/test_deliver.py`. Expected: FAIL (no module `deliver`).
  
- [ ] 
  
  **Step 3:** Implement `deliver.py` and switch the four callers. The tmp-path fixtures in `conftest.py` must also point `chatlog`'s database at the tmp folder; they already do, through `chatlog`.
  
- [ ] 
  
  **Step 4:** Run the whole suite. Expected: the same pass count as Task 1, plus the new checks.
  
- [ ] 
  
  **Step 5:** Commit: "Send reminders for app chats to an outbox, and refuse Yes/No steps there".
  
### Task 3: The bot's private door (`web_door.py`)
**Files:**

- Create: `bot/web_door.py`, `bot/tests/test_web_door.py`.
  
- Modify: `bot/gateway.py`. Factor the body of `handle_message` after the Telegram-only checks into `answer_text(chat_id, name, sender_id, text, ask) -> str | None`, and have the Telegram path call it. Start the door in a thread when `WORKER_SECRET` is set.
  

**Interfaces:**

- [ ] 
  
  `POST /message`:
  
  - Request: body `{"chat_id": "app:<id>", "name": str, "user_id": str, "text": str}`, with the header `X-Worker-Secret`.
    
  - Returns 200 `{"reply": str}`.
    
  - Returns 401 on a wrong or missing secret; 400 on bad JSON, a chat_id not starting `app:`, or text that is empty or over 4000 characters.
    
  
- [ ] 
  
  `GET /outbox?after=<int>` (same secret) returns 200 `{"items": [...]}` from `deliver.outbox_since`.
  
- [ ] 
  
  `GET /health` takes no secret and returns 200 `{"ok": true}`.
  
- [ ] 
  
  `web_door.serve(port=8787, run_schedule=True)`:
  
  - Started on its own (`python web_door.py`), it also runs the scheduled jobs loop: reminders, routines and check-in, every 30 seconds.
    
  - Started from `gateway.py` it gets `run_schedule=False`, because the gateway already runs them.
    
  
- [ ] 
  
  A single `threading.Lock` guards every call into `answer_text`, so messages are handled one at a time.
  
- [ ] 
  
  **Step 1: Failing tests.** Start the door on a free port in a thread with a fake `ask`:
  
  - `test_wrong_secret_is_401`.
    
  - `test_message_returns_reply_and_is_recorded`: reply is the fake answer, and `chatlog.lines_of("app:u1")` has the exchange, prefixed with the name ("Asha: ...").
    
  - `test_non_app_chat_id_is_400`.
    
  - `test_outbox_endpoint_returns_items`.
    
  - `test_two_chats_stay_apart`: two threads send at once to `app:u1` and `app:u2`, and each history holds only its own line.
    
  
- [ ] 
  
  **Step 2:** Run them. Expected: FAIL.
  
- [ ] 
  
  **Step 3:** Implement with `http.server.ThreadingHTTPServer`, and compare secrets with `hmac.compare_digest`.
  
- [ ] 
  
  **Step 4:** Run the full suite. Expected: Telegram checks (`test_gateway.py`) unchanged and passing; new checks pass.
  
- [ ] 
  
  **Step 5:** Commit: "Add the bot's private door for the app server".
  
### Task 4: Server (sign-in, invites, messages)
**Files:**

- Create in `server/`:
  
  - `package.json`, `tsconfig.json`, `.env.example`, `drizzle.config.ts`.
    
  - `src/db/schema.ts`, `src/db/index.ts`.
    
  - `src/auth.ts` (Better Auth).
    
  - `src/invites.ts`, `src/messages.ts`, `src/bot.ts` (the door client and outbox poller).
    
  - `src/app.ts` (Hono routes), `src/index.ts` (start).
    
  - `test/*.test.ts`.
    

**Interfaces:**

- [ ] 
  
  `.env` keys:
  
  - `DATABASE_URL`.
    
  - `ADMIN_USERNAME`, `ADMIN_PASSWORD`.
    
  - `AUTH_SECRET`.
    
  - `BOT_URL` (default `http://127.0.0.1:8787`).
    
  - `WORKER_SECRET`.
    
  - `APP_ORIGIN` (default `http://localhost:8081`).
    
  - `PORT` (default `3000`).
    
  
- [ ] 
  
  Tables:
  
  - Better Auth's own tables, plus `role text default 'member'` on `user`.
    
  - `invites(code pk, created_by, created_at, expires_at, used_by null, used_at null)`.
    
  - `messages(id serial, user_id, sender 'me'|'buddy', text, created_at, outbox_id int unique null)`.
    
  - `outbox_cursor(id=1, last_id int)`.
    
  
- [ ] 
  
  Routes (all JSON; the session comes from a cookie):
  
  - `/api/auth/*`: Better Auth. Email sign-up is turned off, and sign-in is by username.
    
  - `GET /api/me` → `{id, name, username, role}`, or 401.
    
  - `POST /api/invites` (admin) → `{code: "XXXX-XXXX", link: APP_ORIGIN + "/join/" + code, expiresAt}`.
    
  - `GET /api/invites` (admin) → a list of invites with status `open|used|expired`.
    
  - `GET /api/join/:code` → `{valid: bool}`.
    
  - `POST /api/join {code, name, username, password}`:
    
    - It creates the user (hidden email `<username>@familybuddy.local`), marks the invite used in the same transaction, and sets the session cookie.
      
    - The password must be at least 8 characters, and the username 3–20 characters of a–z, 0–9 and underscore.
      
    - On success it returns 201 `{me}`.
      
    - It returns 409 `"That username is taken"` or 410 `"This invite has been used or has expired. Ask for a new one."`.
      
  - `GET /api/messages?before=<id>` → the last 100 of my messages, oldest first.
    
  - `POST /api/messages {text}`:
    
    - It saves my message and calls the bot with chat_id `app:<userId>`, then saves Buddy's reply.
      
    - It returns 201 `{mine, reply}`.
      
    - If the bot can't be reached, or takes more than 120 s, it returns 502 `{mine, error: "Buddy isn't answering right now. Your message is saved; try again in a minute."}`.
      
  
- [ ] 
  
  On startup:
  
  - Run migrations.
    
  - Create or update the admin from `.env`. If the admin user exists with a different password, update it, so `.env` stays the source of truth.
    
  - Start the outbox poller (every 15 s): `GET /outbox?after=last_id`, then insert each item as a `buddy` message for the user named in `app:<userId>`, then save `last_id`.
    
  
- [ ] 
  
  **Step 1:** Scaffold the package and create the databases: `createdb familybuddy && createdb familybuddy_test`. Write `test/helpers.ts`. It points at `familybuddy_test`, empties the tables before each test, and starts a fake bot (a small Hono server on a random port that returns `{reply: "ok: " + text}` and an adjustable outbox).
  
- [ ] 
  
  **Step 2: Failing tests:**
  
  - `auth.test.ts`: the admin can sign in with the `.env` username and password; a wrong password gives 401.
    
  - `invites.test.ts`: the admin makes an invite matching `/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/`; a member doing the same gets 403; a join with that code gives 201 and the code then reads used; a second join with the same code gives 410; a code older than 7 days gives 410; a taken username gives 409 and the invite stays open.
    
  - `messages.test.ts`: a member's send returns reply `"ok: hello"`, and both are stored; another member can't see them; with the fake bot stopped, the send gives 502 and keeps my message; an outbox item for `app:<id>` shows up in that user's messages after one poll; a poll twice doesn't duplicate (unique `outbox_id`).
    
  - `session.test.ts`: the session cookie's max-age is at least 364 days.
    
  
- [ ] 
  
  **Step 3:** Run `cd server && npm test`. Expected: FAIL.
  
- [ ] 
  
  **Step 4:** Implement until green.
  
- [ ] 
  
  **Step 5:** `npm run typecheck` is clean.
  
- [ ] 
  
  **Step 6:** Commit: "Add the app server: sign-in, invites and private chats with Buddy".
  
### Task 5: App (sign-in, join, chat, invites)
**Files:**

- [ ] 
  
  Create in `app/` (via `npx create-expo-app@latest app --template blank-typescript`, then add expo-router):
  
  - `app/_layout.tsx`: loads the Inter Tight font, and sends anyone not signed in to `/sign-in`, unless they're on `/join`.
    
  - `app/sign-in.tsx`: username and password; error "Wrong username or password".
    
  - `app/join/[code].tsx` and `app/join/index.tsx`: type a code, or open the link; then name, username and password; shows the server's error text.
    
  - `app/index.tsx`: the chat. The message list goes newest at the bottom, with Buddy's bubbles on the left and mine on the right. There's a send box. "Buddy is thinking…" shows while waiting. It re-fetches every 15 s to pick up reminders.
    
  - `app/invites.tsx`: admin only. A "Make an invite" button shows the code and link with a copy button, plus a list of past invites with their status.
    
  - `lib/api.ts`: `fetch` with `credentials: "include"`, using base `process.env.EXPO_PUBLIC_SERVER_URL ?? ""`.
    
  - `lib/theme.ts`: the Look F colours.
    
  - `lib/copy.web.ts` / `lib/copy.native.ts`: copy to the clipboard. This is the first swap-file pair.
    
  - `public/manifest.json` and icons from the Doorway logo, so "Add to Home Screen" shows the logo and the name "Buddy".
    
  
- [ ] 
  
  **Step 1:** Scaffold. Then check `npx tsc --noEmit` is clean and `npx expo export -p web` builds.
  
- [ ] 
  
  **Step 2:** Build the screens and run `tsc` again.
  
- [ ] 
  
  **Step 3:** The server serves `app/dist` at `/` when the folder exists, with a fallback to `index.html` for app routes. Add a test in `server/test/static.test.ts`: `GET /join/ABCD-EFGH` returns HTML once `dist` exists.
  
- [ ] 
  
  **Step 4:** Commit: "Add the web app: sign in, join with a code, chat with Buddy".
  
### Task 6: Run it all and check in the browser
- [ ] 
  
  **Step 1:** Add a root `README.md` that describes the three folders and how to start each: the bot door, then `server` with `npm run dev`, then `app` with `npx expo start --web`.
  
- [ ] 
  
  **Step 2:** Start the bot door using whichever model the bot's `.env` already picks, then the server, then the app.
  
- [ ] 
  
  **Step 3:** In the built-in browser:
  
  1. Sign in as admin and make an invite.
    
  2. Open the link in a second tab, join as "Asha" and send "add milk to groceries".
    
  3. Check that Buddy replies and that `bot/lists.json` (worktree copy) has milk.
    
  4. Ask Buddy to remind me in 2 minutes, and check the reminder appears in the chat.
    
  
- [ ] 
  
  **Step 4:** Check phone width (375 px) in the browser.
  
- [ ] 
  
  **Step 5:** Try the iPhone Simulator with Expo (parent plan rule 4). If it can't be done in this session, say so plainly in the report.
  
- [ ] 
  
  **Step 6:** Commit: "Add run instructions for the first slice".
