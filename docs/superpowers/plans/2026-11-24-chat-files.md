# Files in Chat Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Buddy can send a file into an app chat: something fetched from the web, a linked Family paper, or a file Buddy makes, and the app shows it.

**Architecture:** Buddy's SQLite outbox gains an attachment (a file kept in a folder on Buddy's disk, or a paper number). The server's existing `pollOutbox` copies file bytes into a new Postgres table `chat_files` (or records the paper link on the message), then tells Buddy to delete its copy. The app gets each message with a `file` field and downloads it from a new owner-checked route.

**Tech Stack:** Python 3.13 (bot, pytest), Hono + Postgres (server, vitest), Expo web (app). New Python libraries: `openpyxl`, `python-docx`, `python-pptx`, `fpdf2`.

**Spec:** `docs/superpowers/specs/2026-11-24-chat-files-design.md`
## Global Constraints
- 25 MB per file (`MAX_FILE_BYTES = 25_000_000`), checked on Buddy and again on the server.
  
- Allowed kinds: png, jpg, webp, gif, mp4, webm, mov, pdf, docx, doc, xlsx, xls, csv, pptx, ppt, txt. The type is decided from the file's own first bytes (and extension only for zip-based Office files and text), never from what the model says.
  
- App chats only (`deliver.is_app_chat`). Telegram keeps only its existing screenshot.
  
- Only in a live conversation (a `context` with `chat_id`); scheduled messages stay text-only.
  
- Papers: never to kids. Layer 1: `send_paper` is not in `KID_TOOLS` and refuses `context["kid"]`. Layer 2: the server refuses a paper for any chat whose user id starts with `kid:`.
  
- Papers are linked, not copied: the message stores `paper_id`; a removed paper shows "This paper was removed".
  
- Only the chat's owner can download a file (`ownThread`), and a paper only if that owner is a grown-up (`whoIs`).
  
- The AI model never sees a file's bytes or a paper's contents; it is only told what was sent.
  
- Downloads from the web: public addresses only (`browser.check_public`).
  
- Plain words in every message the family sees.
  
## Review Focus
- A model asking to send a paper inside a kid's chat by passing a paper id directly: both layers refuse.
  
- A file that disappears from Buddy's disk between the outbox read and the server's fetch: the server skips it, writes "That file couldn't be delivered", and moves on (the poll must not get stuck).
  
- A website returning HTML while claiming to be a PDF: type is read from bytes, so it's refused.
  
- A paper removed after it was sent: the chat shows "This paper was removed", and the download route returns 404, not another paper.
  
- The same outbox item polled twice (server restart mid-copy): no duplicate message, no duplicate file (`outbox_id` unique, insert + file in one transaction).
  

* * *
### Task 1: Buddy's outbox can carry a file
**Files:**

- Create: `bot/chat_files.py`
  
- Modify: `bot/deliver.py` (outbox columns, `send_file`, `outbox_since`)
  
- Modify: `bot/web_door.py` (two routes)
  
- Test: `bot/tests/test_chat_files.py`
  

**Interfaces:**

- [ ] 
  
  Produces:
  
  - `chat_files.MAX_FILE_BYTES = 25_000_000`
    
  - `chat_files.kind_of(path: str, filename: str) -> str` — returns a MIME type from the bytes (and extension for Office/zip and text), raises `ValueError("Buddy can't send that kind of file.")`.
    
  - `chat_files.FOLDER = paths.data("outbox_files")`
    
  - `deliver.send_file(chat_id: str, caption: str, path: str, filename: str) -> int` — checks app chat, size and kind, moves the file into `FOLDER` under the new outbox id, inserts an outbox row with `file_name`, `file_mime`, `file_size`; returns the outbox id.
    
  - `deliver.send_paper(chat_id: str, caption: str, paper_id: int) -> int` — inserts a row with `paper_id`.
    
  - `outbox_since` items gain `"file": {"name", "mime", "size"}` or `"paper": <id>`.
    
  - Door: `GET /outbox/<id>/file` (worker secret) → the bytes with `content-type`; 404 if gone. `POST /outbox/<id>/file/done` → deletes Buddy's copy.
    
  
- [ ] 
  
  **Step 1: Write failing tests** in `bot/tests/test_chat_files.py` (use the `tmp_list`/`tmp_path` fixtures so nothing touches real data):
  
  - `test_a_png_is_put_in_the_outbox_with_its_name_type_and_size`
    
  - `test_too_big_is_refused_with_plain_words` (file of `MAX_FILE_BYTES + 1` → `ValueError` mentioning "25 MB")
    
  - `test_html_pretending_to_be_pdf_is_refused` (`b"<html>"` named `x.pdf`)
    
  - `test_xlsx_docx_pptx_are_recognised` (zip bytes + extension → right MIME)
    
  - `test_files_are_only_for_app_chats` (`chat_id=900` → `ValueError`)
    
  - `test_a_paper_is_a_number_not_a_file`
    
  - `test_the_door_hands_over_the_bytes_then_forgets_them` (GET returns bytes; after POST done, GET is 404 and the file is gone from disk)
    
  - `test_the_door_needs_the_secret` (no header → 401/403 as other routes)
    
  
- [ ] 
  
  **Step 2:** Run `cd bot && .venv/bin/python -m pytest tests/test_chat_files.py -q`. Expected: FAIL (no module `chat_files`).
  
- [ ] 
  
  **Step 3:** Implement. Outbox columns are added the way `open_outbox` already adds `ask`/`choices` (`ALTER TABLE` when missing): `file_name`, `file_mime`, `file_size`, `paper_id`. Stored file path is `FOLDER/<outbox id>` (no user-given name on disk).
  
- [ ] 
  
  **Step 4:** Run the new tests, then the whole suite: `.venv/bin/python -m pytest -q`. Expected: all pass.
  
- [ ] 
  
  **Step 5:** Commit: `Buddy's outbox can carry a file or a paper number`.
  
### Task 2: The server keeps files and serves them to the chat's owner
**Files:**

- Modify: `server/src/db.ts` (table + column)
  
- Modify: `server/src/bot.ts` (`pollOutbox`)
  
- Modify: `server/src/app.ts` (`asMessage`, new download route)
  
- Modify: `server/src/threads.ts` (chat-list preview)
  
- Test: `server/test/chat-files.test.ts` (follow `server/test/helpers.ts` and the fake bot used in `chats.test.ts`)
  

**Interfaces:**

- [ ] 
  
  Consumes: Task 1's outbox item shape and door routes.
  
- [ ] 
  
  Produces:
  
  - Table `chat_files (message_id integer PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE, filename text, mime text, size integer, data bytea)`.
    
  - Column `messages.paper_id integer` (no foreign key, so a removed paper leaves the link to show "removed").
    
  - Message JSON gains `file?: { name: string; mime: string; size: number; url: string; removed?: true }`, where `url = /api/chats/:chatId/messages/:id/file`. For a paper: `name` is the paper's title, `mime`/`size` from the paper, `removed: true` if the paper is gone.
    
  - Route `GET /api/chats/:id/messages/:mid/file` (owner via `whoAny` + `ownThread`; the message must belong to that chat; for a paper also `whoIs` must be a grown-up and the paper must exist). Headers as `/api/papers/:id/file` (`nosniff`, `private, no-store`, safe filename).
    
  - Chat list `last.text` shows `📎 <name>` when the newest message has a file and empty text.
    
  
- [ ] 
  
  **Step 1: Write failing tests** in `server/test/chat-files.test.ts`:
  
  - `a file from Buddy's outbox lands in the chat and can be downloaded by its owner`
    
  - `another grown-up cannot download it` (404)
    
  - `the same outbox item polled twice makes one message and one file`
    
  - `a file Buddy no longer has is skipped with a plain note and the poll moves on`
    
  - `a file over 25 MB or of an unknown type is refused by the server too`
    
  - `a paper sent to a grown-up's chat links to the paper`
    
  - `a paper is never attached in a kid's chat` (user id `kid:…` → message says Buddy can't share papers here; no `paper_id` stored)
    
  - `a removed paper shows as removed and its download is 404`
    
  - `the chat list shows 📎 and the file name`
    
  
- [ ] 
  
  **Step 2:** `cd server && npm test -- chat-files`. Expected: FAIL.
  
- [ ] 
  
  **Step 3:** Implement. In `pollOutbox`, for an item with `file`: fetch `GET {botUrl}/outbox/<id>/file`, re-check size and type (reuse `pictureType`-style byte checks), insert the message and the `chat_files` row in one transaction, then `POST …/file/done`. For `paper`: kid check, then insert the message with `paper_id`.
  
- [ ] 
  
  **Step 4:** `npm test`. Expected: all pass.
  
- [ ] 
  
  **Step 5:** Commit: `Server keeps chat files and serves them only to the chat's owner`.
  
### Task 3: Buddy knows the list of papers
**Files:**

- Create: `bot/papers_list.py`
  
- Modify: `bot/web_door.py` (`PUT /papers`, `papers_version` in `/health`)
  
- Create: `server/src/papers.ts` (`pushPapers`, `syncPapers`), call from paper add/edit/remove in `app.ts` and from the poll loop beside `syncLogins`
  
- Tests: `bot/tests/test_papers_list.py`, add to `server/test/chat-files.test.ts`
  

**Interfaces:**

- [ ] 
  
  Produces: `papers_list.apply(given: dict)` (keeps `version` and `[{id, title, person, expires}]` in memory, like `vault.apply`); `papers_list.version`; `papers_list.find(id_or_title: str) -> dict | None`; `papers_list.describe() -> str` (one line per paper for the model). Never any file bytes. Server bumps a `papers_version` setting on add, edit and remove.
  
- [ ] 
  
  **Step 1: Failing tests:** `test_the_list_holds_titles_not_files`, `test_find_by_number_or_title`, server `adding or removing a paper hands Buddy a new list`.
  
- [ ] 
  
  **Step 2:** Run both test commands. Expected: FAIL.
  
- [ ] 
  
  **Step 3:** Implement, mirroring `vault.apply`/`pushLogins`/`syncLogins`.
  
- [ ] 
  
  **Step 4:** Both suites pass.
  
- [ ] 
  
  **Step 5:** Commit: `Buddy knows the list of family papers (titles only)`.
  
### Task 4: Buddy's steps for fetched files and papers
**Files:**

- Modify: `bot/tools.py` (screenshot in app chats; new `send_paper` and `fetch_file` tools; `TOOLS` entries; `WAYS_OUT` gets `fetch_file`)
  
- Modify: `bot/browser.py` (new action `download` with `ref`)
  
- Modify: `bot/deliver.py` (remove `NO_PICTURES_IN_APP` use)
  
- Test: `bot/tests/test_sending_files.py`
  

**Interfaces:**

- [ ] 
  
  Consumes: `deliver.send_file`, `deliver.send_paper`, `papers_list.find`, `browser.check_public`, `browser.ensure_public`.
  
- [ ] 
  
  Produces:
  
  - `send_screenshot(context)` works in app chats via `deliver.send_file` (Telegram path unchanged).
    
  - Browser action `download` (`ref` = tag of the link/button): runs `agent-browser download @ref <tmp path>` after `ensure_public`, then `deliver.send_file`.
    
  - Tool `fetch_file` (`url`, `caption`): `check_public(url)`, `requests.get(..., stream=True, timeout=60)`, stops past 25 MB, then `deliver.send_file`. Not a kid tool.
    
  - Tool `send_paper` (`paper` = number or title, `caption`): refuses `context.get("kid")` and non-app chats; unknown paper → "I couldn't find that paper. These are saved: …". Not in `KID_TOOLS`.
    
  - What the model is told afterwards: "Sent () to the chat." Never the contents.
    
  
- [ ] 
  
  **Step 1: Failing tests:** `test_a_screenshot_now_reaches_an_app_chat`, `test_download_refuses_a_private_page`, `test_fetch_refuses_a_home_network_address` (`http://192.168.1.5/x.pdf`), `test_fetch_stops_past_25_mb`, `test_a_kid_cannot_send_a_paper_even_by_number`, `test_send_paper_is_not_offered_to_kids` (`"send_paper" not in KID_TOOLS`), `test_the_model_is_told_what_was_sent_not_what_is_in_it`.
  
- [ ] 
  
  **Step 2:** `.venv/bin/python -m pytest tests/test_sending_files.py -q`. Expected: FAIL.
  
- [ ] 
  
  **Step 3:** Implement.
  
- [ ] 
  
  **Step 4:** Whole bot suite passes.
  
- [ ] 
  
  **Step 5:** Commit: `Buddy can send screenshots, downloads, web files and papers into app chats`.
  
### Task 5: Buddy can make files
**Files:**

- Create: `bot/make_files.py`
  
- Modify: `bot/tools.py` (tool `make_file`; add to `KID_TOOLS`)
  
- Modify: `bot/requirements.txt` (`openpyxl`, `python-docx`, `python-pptx`, `fpdf2`)
  
- Test: `bot/tests/test_make_files.py`
  

**Interfaces:**

- [ ] 
  
  Produces: `make_files.build(kind: str, title: str, content: dict, folder: str) -> tuple[str, str]` returning `(path, filename)`. `kind` ∈ `xlsx`, `csv`, `docx`, `pdf`, `pptx`. Content shapes (the tool's input schema says the same):
  
  - `xlsx` / `csv`: `{"sheets": [{"name": str, "rows": [[cell, …], …]}]}` (csv uses the first sheet).
    
  - `docx` / `pdf`: `{"blocks": [{"heading": str} | {"text": str} | {"bullets": [str]}]}`.
    
  - `pptx`: `{"slides": [{"title": str, "bullets": [str]}]}`.
    
  - Filename is the tidied title plus the extension. Refuses more than 5,000 rows or 100 slides in plain words.
    
  
- [ ] 
  
  **Step 1: Failing tests:** one per kind that builds a file and reads it back with the same library (cell A1, first heading, first slide title); `test_pdf_handles_hindi_and_telugu_letters_or_says_it_cant` (pick a bundled font that covers them, or refuse plainly); `test_make_file_lands_in_the_outbox`.
  
- [ ] 
  
  **Step 2:** Install the new requirements into `bot/.venv`; run the test file. Expected: FAIL.
  
- [ ] 
  
  **Step 3:** Implement.
  
- [ ] 
  
  **Step 4:** Whole bot suite passes; `docker build -f bot/Dockerfile .` still passes (new libraries install in the image).
  
- [ ] 
  
  **Step 5:** Commit: `Buddy can make spreadsheets, documents, slides and PDFs`.
  
### Task 6: The app shows files
**Files:**

- Modify: `app/src/lib/api.ts` (`Message.file`)
  
- Modify: `app/src/lib/ChatView.tsx` (Buddy bubble shows the file)
  
- Create: `app/src/lib/FileCard.tsx`
  

**Interfaces:**

- [ ] 
  
  Consumes: Task 2's `file` field and URL.
  
- [ ] 
  
  Produces: in a Buddy bubble, below the text: image (`image/*`) shown up to the bubble's width, tap opens full size in a new tab; video (`video/*`) as a `<video controls>` on web; anything else a card with icon, name and size (e.g. "1.2 MB") that opens the URL. `removed` shows "This paper was removed" with no link.
  
- [ ] 
  
  **Step 1:** No unit test harness exists for app screens; verify in the browser instead (next step).
  
- [ ] 
  
  **Step 2:** Implement, run `npx tsc --noEmit` in `app/`. Expected: no errors.
  
- [ ] 
  
  **Step 3:** Run the app locally (server + Buddy), ask Buddy for: a screenshot of a public page, a made spreadsheet, a paper; and as a kid, ask for a paper. Check each in the browser pane, including at phone width. Expected: picture shows, spreadsheet card downloads and opens, paper card opens, kid gets a plain refusal.
  
- [ ] 
  
  **Step 4:** Commit: `The app shows pictures, videos and file cards in chat`.
  
### Task 6b: Uploading a file in chat (added 2026-11-24 at the family's request)

**Files:** `server/src/app.ts` (`POST /api/chats/:id/files`), `bot/web_door.py` (`/message` accepts `file`), `app/src/lib/Composer.tsx` (+ → "A file for Buddy"), tests in `server/test/chat-files.test.ts` and `bot/tests/test_chat_files.py`.

**Interfaces:**
- `POST /api/chats/:id/files` (multipart `file`, optional `text`; grown-ups and kids, chat owner only; ≤ 25 MB; `fileKind` must accept it) saves a `me` message with a `chat_files` row, then sends Buddy the message with `file: {data (base64), mime, name}` like `sendIn` does.
- Door `/message` with `file`: photos → `attachments.photo_piece`, PDFs → `attachments.file_piece` (words read as today), anything else → Buddy is told "A file called <name> was attached; I can't read that kind yet." Text may be empty when a file is given.
- [ ] Tests first: `a grown-up uploads a PDF and Buddy is sent it to read`, `a kid can upload too`, `an upload in someone else's chat is refused`, `an unknown kind or over 25 MB is refused`; bot: `the door hands an uploaded photo to Buddy as a picture`.
- [ ] Implement; both suites pass; commit `People can upload a file into a chat`.

### Task 6c: Files page in Me (added 2026-11-24 at the family's request)

**Decided by the family:** every grown-up sees every family file (all chats, kids' too) and can delete any; a kid sees only files in their own chats and can't delete anything. Papers stay in Family papers (not listed here; a linked paper in a chat is shown as a link only).

**Interfaces:**
- `GET /api/files` → `[{ id (message id), chat (thread id), owner (name), from: "me" | "buddy", name, mime, size, createdAt, url }]` newest first. Grown-up (`whoIs`): everyone's; kid (`whoAny` with `kid:` id): own chats only.
- `POST /api/files/:id/remove` → grown-ups only (kid → 403); deletes the `chat_files` row; the message stays and shows "This file was deleted".
- Download for a grown-up viewing another person's file: `GET /api/files/:id` (grown-up: any file; kid: own only). The chat route stays owner-only.
- App: Me → Files (list with icon, name, who, when, size; tap opens; grown-ups get Delete with a confirm step). Kids' Me shows Files without Delete.
- [ ] Tests first: `a grown-up sees every family file`, `a kid sees only their own`, `a kid cannot delete`, `a grown-up deletes a kid's file and the chat shows it was deleted`, `another grown-up can open a file from the list`.
- [ ] Implement; suites pass; check in the browser; commit `Me → Files: see and delete the family's files`.

### Task 7: Ship it
- [ ] 
  
  Run both suites; push the branch; open a pull request into main; after merge, Railway deploys from main on its own. Check the Railway build passes and Buddy's `/health` answers.
