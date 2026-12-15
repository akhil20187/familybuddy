"""The bot's private door for the family app.

Only the app's server talks to it. It listens on this computer alone
(127.0.0.1), and every request except /health must carry the secret from
.env (WORKER_SECRET) in the X-Worker-Secret header.

  POST /message      {"chat_id": "app:<id>", "name": "...", "user_id": "...", "text": "...", "thread": "7"}  ->  {"reply": "..."}
                     "thread" is optional: which of the person's chats this is. Buddy is handed only that thread's lines.
  GET  /outbox?after=N                                       ->  {"items": [...]}  reminders and routines for app chats
                     A reply's chat_id names its thread ("app:<id>#7"); reminders and routines name only the person.
  GET  /health                                               ->  {"ok": true}
  GET  /backup                                               ->  every data file, as one .tar.gz (see backup.py)
  GET  /backup/status                                        ->  {"empty": true}  when Buddy holds nothing of the family's
  POST /erase                                                ->  {"ok": true}  deletes every data file
  POST /import       the bytes of such a .tar.gz             ->  {"imported": <files>}  puts them in place

Run it alone with:  .venv/bin/python web_door.py     (gateway.py also opens it when WORKER_SECRET is set)
"""

import base64
import hmac
import json
import os
import re
import socket
import threading
import time
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

from dotenv import load_dotenv

import ai_settings
import approvals
import attachments
import backup
import calendar_reader
import chat_files
import chatlog
import family_calendar
import family_clock
import food
import papers_list
import vault
import meals
import people
import timetables
import deliver
import gateway
import list_alerts
import lists
import sharing
import memory
from model import KEY_REFUSED, ask_for_files, ask_model, key_refused

PORT = 8787
MAX_TEXT = 4000
# Added to what a kid on the family iPad says, so Buddy answers like it's talking to a child.
# (The kid-safe limits themselves are in code: see KID_TOOLS in tools.py.)
KID_NOTE = ("(this is a child in the family on the kids' iPad: keep answers short, simple and kind; "
            "don't share or change grown-up things like bills, family papers or other people's chats)")
# A thread's name: short, plain letters and numbers, so it can't be mistaken for anything else.
THREAD_NAME = re.compile(r"[A-Za-z0-9_-]{1,40}")
MAX_BODY = 64_000
# An uploaded file arrives as base64 inside JSON: 10 MB of file is about 13.4 MB of text.
MAX_UPLOAD_BODY = 14_000_000
# Buddy's part of a family backup (see backup.py).
MAX_IMPORT_BODY = backup.MOST_BYTES


def uploaded_piece(file, text):
    """A file someone uploaded in an app chat, ready for Buddy: (piece for the model, note, text).

    Photos are shown as pictures and PDFs are read, exactly as when sent on Telegram. Anything
    else (or a file too big to hand over) is named, so it is never silently ignored. The file's
    name was chosen by whoever made it, so it goes with the file, never beside the person's words.
    """
    name = attachments.tidy_name(file.get("name"))
    mime = str(file.get("mime") or "")
    text = text or "(sent a file)"
    data = None
    if file.get("data"):
        try:
            data = base64.b64decode(str(file["data"]), validate=True)
        except ValueError:
            data = None
    try:
        if data and mime in ("image/jpeg", "image/png", "image/webp", "image/gif"):
            return attachments.photo_piece(data, mime), "(sent a photo)", text
        if data and mime == "application/pdf":
            words, pages_read, pages_in_all = attachments.pdf_words(data)
            return (attachments.file_piece(name, words, pages_read, pages_in_all),
                    "(sent a PDF, " + str(pages_in_all) + " page(s))", text)
    except attachments.Unreadable as problem:
        return None, "", text + "\n\n(" + str(problem) + ")"
    # Named inside the marked outside-text piece (like a PDF's words), never beside their words.
    return (attachments.file_piece(name, "(Buddy can't read this kind of file yet. It is saved in the chat.)", 0, 0),
            "(sent a file Buddy can't read yet)", text)


def read_with_model(data, kind, filename, who, today, ask):
    """Kept separate so the checks can stand in for the model."""
    return calendar_reader.read_events(data, kind, filename, who, today, ask)


def read_timetable_with_model(data, kind, filename, ask):
    """Kept separate so the checks can stand in for the model."""
    return calendar_reader.read_timetable(data, kind, filename, ask)


def read_menu_with_model(data, kind, filename, week, today, ask):
    """Kept separate so the checks can stand in for the model."""
    return calendar_reader.read_menu(data, kind, filename, week, today, ask)


def make_server(port, secret, ask=None):
    """A door on 127.0.0.1:port. ask is the model to use (a pretend one in the checks)."""
    if not secret:
        raise RuntimeError("WORKER_SECRET is empty, so the door would be open to anyone on this computer.")

    class Door(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass  # no request lines in the output, so no family words end up in logs

        def send_json(self, status, body):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def allowed(self):
            given = self.headers.get("X-Worker-Secret", "")
            if hmac.compare_digest(given.encode(), secret.encode()):
                return True
            self.send_json(401, {"error": "wrong secret"})
            return False

        def read_body(self, most=MAX_BODY):
            """The request's JSON body, or None if it is missing, too big or not JSON."""
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length < 0 or length > most:
                    return None
                body = json.loads(self.rfile.read(length) or b"{}")
            except ValueError:
                return None
            return body if isinstance(body, dict) else None

        def do_GET(self):
            address = urlparse(self.path)
            if address.path == "/health":
                return self.send_json(200, {"ok": True, "ai_version": ai_settings.version, "logins_version": vault.version,
                                             "papers_version": papers_list.version})
            if not self.allowed():
                return
            if address.path == "/backup":
                # Waits its turn, so no list or chat is half-changed in the copy.
                with gateway.TURN_LOCK:
                    data = backup.make()
                self.send_response(200)
                self.send_header("Content-Type", "application/gzip")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            if address.path == "/backup/status":
                return self.send_json(200, {"empty": not backup.has_family_data()})
            if re.fullmatch(r"/outbox/\d+/file", address.path):
                # A file waiting for the server (see chat_files.py). Its type was checked when it went in.
                number = int(address.path.split("/")[2])
                item = next((i for i in deliver.outbox_since(number - 1) if i["id"] == number), None)
                if not item or "file" not in item or not os.path.exists(chat_files.where(number)):
                    return self.send_json(404, {"error": "that file isn't here any more"})
                with open(chat_files.where(number), "rb") as f:
                    data = f.read()
                self.send_response(200)
                self.send_header("Content-Type", item["file"]["mime"])
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            if address.path == "/outbox":
                try:
                    after = int(parse_qs(address.query).get("after", ["0"])[0])
                except ValueError:
                    return self.send_json(400, {"error": "after must be a number"})
                return self.send_json(200, {"items": deliver.outbox_since(after)})
            if address.path == "/lists":
                # Only the lists this person may see, each saying who it's for.
                viewer = (parse_qs(address.query).get("user_id") or [None])[0]
                seen = sharing.visible(lists.load_all(), viewer)
                return self.send_json(200, {"lists": [{**entry, "label": sharing.label_of(entry["name"]),
                                                       **list_sharing(entry["name"], viewer)}
                                                      for entry in lists.summary(seen)]})
            if address.path.startswith("/lists/"):
                name = lists.tidy(unquote(address.path[len("/lists/"):]))
                viewer = (parse_qs(address.query).get("user_id") or [None])[0]
                if not sharing.can_see(name, viewer):
                    return self.send_json(404, {"error": "no such list"})
                return self.send_json(200, {"name": name, "label": sharing.label_of(name), "items": lists.full_items(name),
                                            **list_sharing(name, viewer)})
            if address.path == "/notes":
                return self.send_json(200, {"facts": memory.facts()})
            if address.path == "/people":
                return self.send_json(200, {"people": people.all_people()})
            if address.path.startswith("/timetable/"):
                return self.send_json(200, timetables.info(unquote(address.path[len("/timetable/"):])))
            if address.path == "/approvals/always":
                # What this person said "Always allow" to (Me → Logins for Buddy shows it).
                person = (parse_qs(address.query).get("user_id") or [""])[0]
                return self.send_json(200, {"keys": approvals.always_for(person)})
            if address.path == "/meals":
                query = parse_qs(address.query)
                start, end = (query.get("from") or [""])[0], (query.get("to") or [""])[0]
                if not (food.is_day(start) and food.is_day(end)):
                    return self.send_json(400, {"error": "from and to must be dates written YYYY-MM-DD"})
                return self.send_json(200, meals.info(start, end))
            if address.path == "/food":
                query = parse_qs(address.query)
                start, end = (query.get("from") or [""])[0], (query.get("to") or [""])[0]
                if not (food.is_day(start) and food.is_day(end)):
                    return self.send_json(400, {"error": "from and to must be dates written YYYY-MM-DD"})
                return self.send_json(200, food.info(start, end))
            one = re.fullmatch(r"/calendar/([0-9a-f]{1,32})", address.path)
            if one:
                event = family_calendar.get_event(one.group(1))
                return self.send_json(200, {"event": event}) if event else self.send_json(404, {"error": "no such event"})
            if address.path == "/calendar/all":
                # Every event as saved, repeats not spread out: for the phone calendar link.
                return self.send_json(200, {"events": family_calendar.load()})
            if address.path == "/calendar":
                query = parse_qs(address.query)
                try:
                    found = family_calendar.events_between(query.get("from", [""])[0], query.get("to", [""])[0])
                except ValueError as problem:
                    return self.send_json(400, {"error": str(problem)})
                return self.send_json(200, {"events": found})
            self.send_json(404, {"error": "no such page"})

        def do_PUT(self):
            if not self.allowed():
                return
            if urlparse(self.path).path == "/papers":
                # Which Family papers are saved: titles only (see papers_list.py).
                try:
                    papers_list.apply(self.read_body() or {})
                except (ValueError, AttributeError) as problem:
                    return self.send_json(400, {"error": str(problem)})
                return self.send_json(200, {"ok": True})
            if urlparse(self.path).path == "/clock":
                # The family's time zone, from the admin's device (see family_clock.py).
                body = self.read_body() or {}
                if not family_clock.valid(body.get("tz")):
                    return self.send_json(400, {"error": "tz must be a time zone like Asia/Kolkata"})
                return self.send_json(200, {"applied": family_clock.apply(body["tz"])})
            if urlparse(self.path).path == "/accounts":
                # The family app's grown-ups (id and name), so lists can be shared by name.
                body = self.read_body() or {}
                if not isinstance(body.get("accounts"), list):
                    return self.send_json(400, {"error": "accounts must be a list"})
                return self.send_json(200, {"saved": sharing.save_accounts(body["accounts"])})
            if urlparse(self.path).path == "/logins":
                # The family's saved website logins, kept in memory only (see vault.py).
                try:
                    vault.apply(self.read_body() or {})
                except (ValueError, AttributeError) as problem:
                    return self.send_json(400, {"error": str(problem)})
                return self.send_json(200, {"ok": True})
            if urlparse(self.path).path != "/ai":
                return self.send_json(404, {"error": "no such page"})
            body = self.read_body()
            try:
                ai_settings.apply(body or {})
            except ValueError as problem:
                return self.send_json(400, {"error": str(problem)})
            self.send_json(200, {"ok": True})

        def do_POST(self):
            if not self.allowed():
                return
            address = urlparse(self.path).path
            if re.fullmatch(r"/outbox/\d+/file/done", address):
                # The server has its own copy now, so Buddy forgets this one.
                chat_files.forget(int(address.split("/")[2]))
                return self.send_json(200, {"ok": True})
            if address == "/import":
                return self.import_backup()
            if address == "/erase":
                with gateway.TURN_LOCK:
                    backup.erase()
                    gateway.conversations.clear()
                return self.send_json(200, {"ok": True})
            if address == "/calendar/read":
                return self.read_upload()
            if address == "/timetable/read":
                return self.read_upload(timetable=True)
            if address == "/food/read":
                return self.read_upload(menu=True)
            if address == "/approvals/always/stop":
                body = self.read_body() or {}
                approvals.stop_always(str(body.get("user_id") or ""), str(body.get("key") or ""))
                return self.send_json(200, {"ok": True})
            if address == "/approvals/answer":
                body = self.read_body() or {}
                if body.get("choice") not in ("yes", "always", "no", "code") or not body.get("number") or not body.get("user_id"):
                    return self.send_json(400, {"error": "number, choice (yes, always, no or code) and user_id are needed"})
                return self.send_json(200, gateway.answer_app_press(str(body["number"]), body["choice"],
                                                                     str(body["user_id"]), ask=ask or ask_model,
                                                                     code=body.get("code")))
            if address == "/meals":
                body = self.read_body() or {}
                with gateway.TURN_LOCK:
                    saved = meals.set_days(body.get("days") or {}, clear_empty=True)
                return self.send_json(200, {"saved": saved})
            if address in ("/food", "/food/vote"):
                body = self.read_body() or {}
                try:
                    with gateway.TURN_LOCK:
                        if address == "/food/vote":
                            food.vote(str(body.get("date") or ""), body.get("kid"), body.get("vote"))
                            return self.send_json(200, {"ok": True})
                        saved = food.set_days(body.get("days") or {}, source=body.get("source"), clear_empty=True)
                except ValueError as problem:
                    return self.send_json(400, {"error": str(problem)})
                return self.send_json(200, {"saved": saved})
            if address.startswith("/timetable/"):
                body = self.read_body() or {}
                try:
                    with gateway.TURN_LOCK:
                        week = timetables.set_week(unquote(address[len("/timetable/"):]), body.get("week") or {},
                                                   source=body.get("source"))
                except ValueError as problem:
                    return self.send_json(400, {"error": str(problem)})
                return self.send_json(200, {"week": week})
            if address == "/people" or address.startswith("/people/") or address.startswith("/calendar/"):
                return self.family_and_calendar(address)
            if address == "/notes" or address.startswith("/notes/"):
                return self.change_facts(address)
            match = re.fullmatch(r"/lists/([^/]+)/(add|remove|tick|untick|archive-done|clear|archive|unarchive|edit|share|rename)", address)
            if match:
                return self.change_list(lists.tidy(unquote(match.group(1))), match.group(2))
            if address != "/message":
                return self.send_json(404, {"error": "no such page"})
            # A message can carry a file the person uploaded (see uploaded_piece), so it may be big.
            body = self.read_body(most=MAX_UPLOAD_BODY)
            try:
                chat_id, name = str(body["chat_id"]), str(body["name"]).strip() or "Someone"
                user_id, text = str(body["user_id"]), str(body.get("text") or "").strip()
                thread = body.get("thread")
                thread = None if thread is None else str(thread)
            except (KeyError, TypeError):
                return self.send_json(400, {"error": "bad message"})
            if thread is not None and not THREAD_NAME.fullmatch(thread):
                return self.send_json(400, {"error": "thread must be 1 to 40 letters, numbers, - or _"})
            if not deliver.is_app_chat(chat_id) or chatlog.THREAD_MARK in chat_id:
                return self.send_json(400, {"error": "chat_id must start with app: and name no thread"})
            piece, file_note = None, ""
            if isinstance(body.get("file"), dict):
                piece, file_note, text = uploaded_piece(body["file"], text)
            if not text or len(text) > MAX_TEXT:
                return self.send_json(400, {"error": "text must be 1 to " + str(MAX_TEXT) + " characters"})
            try:
                # A kid on the family iPad: Buddy is told, so it answers simply and keeps grown-up things back.
                kid = body.get("kid") is True
                note = " ".join(x for x in (KID_NOTE if kid else "", file_note) if x)
                answer = gateway.answer_text(chat_id, name, user_id, text, ask=ask or ask_model, thread=thread,
                                             piece=piece, note=note, kid=kid)
            except Exception as problem:
                print("The door could not answer:", type(problem).__name__)
                if key_refused(problem):
                    # Said in the chat, so the family knows what to do. Not kept in the outbox
                    # or the conversation: it isn't part of what Buddy and the family talked about.
                    print("The AI service turned the key away. Paste a new one in the app: Me -> AI model.")
                    return self.send_json(200, {"reply": KEY_REFUSED, "outbox_id": None})
                return self.send_json(500, {"error": "Something went wrong on my side. Please try again."})
            # The reply also waits in the outbox. If the server stopped waiting because this took
            # long, it still collects the reply from there; the number stops it being added twice.
            # It is labelled with its thread, so it lands back in the thread it answers.
            number = deliver.send_message(chatlog.log_name(chat_id, thread), answer, kind="reply") if answer else None
            self.send_json(200, {"reply": answer or "", "outbox_id": number})

        def import_backup(self):
            """Put Buddy's part of a family backup in place. A bad backup changes nothing."""
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = -1
            if length <= 0 or length > MAX_IMPORT_BODY:
                return self.send_json(400, {"error": "Buddy's part of the backup is missing or too big."})
            data = self.rfile.read(length)
            try:
                with gateway.TURN_LOCK:
                    imported = backup.bring_in(data)
                    # Forget the conversations held in memory, so Buddy reads the imported ones.
                    gateway.conversations.clear()
                    family_clock.load_saved()
            except backup.BadBackup as problem:
                return self.send_json(400, {"error": str(problem)})
            except Exception as problem:
                print("Could not import the backup:", type(problem).__name__)
                return self.send_json(500, {"error": "Buddy couldn't put its files in place."})
            return self.send_json(200, {"imported": imported})

        def change_facts(self, address):
            """A grown-up adds, changes or deletes one of Buddy's facts in the app (Me, About the family)."""
            body = self.read_body() or {}
            if not isinstance(body, dict):
                return self.send_json(400, {"error": "bad request"})
            gone = "That fact is gone. It may have been deleted on another phone."
            try:
                if address == "/notes":
                    fact = memory.add(body.get("person"), body.get("kind"), body.get("text"), "grown-up")
                    return self.send_json(200, {"fact": fact})
                match = re.fullmatch(r"/notes/([0-9a-f]{6})/(edit|remove)", address)
                if not match:
                    return self.send_json(404, {"error": gone})
                if match.group(2) == "remove":
                    memory.remove(match.group(1))
                    return self.send_json(200, {"ok": True})
                changes = {key: body[key] for key in ("person", "kind", "text") if key in body}
                return self.send_json(200, {"fact": memory.edit(match.group(1), changes, "grown-up")})
            except LookupError:
                return self.send_json(404, {"error": gone})
            except ValueError as problem:
                return self.send_json(400, {"error": str(problem)[:1].upper() + str(problem)[1:] + "."})

        def family_and_calendar(self, address):
            """Add, change or remove family people and calendar events."""
            body = self.read_body() or {}
            try:
                with gateway.TURN_LOCK:
                    if address == "/people":
                        person = people.add_person(body.get("name"), body.get("kind", "kid"), body.get("class_name", ""))
                        return self.send_json(200, {"person": person})
                    if address == "/calendar/add":
                        event = family_calendar.add_event(body.get("event") or {}, by=body.get("by"),
                                                          source=body.get("source") or "app", by_chat=body.get("by_chat"))
                        duplicate = bool(event.pop("duplicate", False))
                        return self.send_json(200, {"event": event, "duplicate": duplicate})
                    found = re.fullmatch(r"/(people|calendar)/([0-9a-f]{1,32})/(edit|remove)", address)
                    if not found:
                        return self.send_json(404, {"error": "no such page"})
                    kind, the_id, how = found.groups()
                    if kind == "people" and how == "edit":
                        return self.send_json(200, {"person": people.change_person(the_id, body)})
                    if kind == "people":
                        people.remove_person(the_id)
                        return self.send_json(200, {"ok": True})
                    if how == "edit":
                        return self.send_json(200, {"event": family_calendar.change_event(the_id, body.get("changes") or {})})
                    family_calendar.remove_event(the_id)
                    return self.send_json(200, {"ok": True})
            except ValueError as problem:
                status = 409 if "already" in str(problem) else 400
                return self.send_json(status, {"error": str(problem)})

        def read_upload(self, timetable=False, menu=False):
            """Read a school calendar (or timetable) PDF or photo for review. Nothing is saved."""
            body = self.read_body(most=MAX_UPLOAD_BODY)
            try:
                data = base64.b64decode(str((body or {})["data"]), validate=True)
                kind, filename = str(body.get("kind", "")), str(body.get("filename", ""))
                who = [str(w) for w in body.get("who") or []][:12]
                today = str(body.get("today") or date.today().isoformat())
            except (KeyError, TypeError, ValueError):
                return self.send_json(400, {"error": "bad upload"})
            try:
                with gateway.TURN_LOCK:
                    if timetable:
                        return self.send_json(200, {"week": read_timetable_with_model(data, kind, filename, ask or ask_for_files)})
                    if menu:
                        week = str(body.get("week") or "")
                        if not food.is_day(week):
                            return self.send_json(400, {"error": "week must be a Monday written YYYY-MM-DD"})
                        return self.send_json(200, {"days": read_menu_with_model(data, kind, filename, week, today, ask or ask_for_files)})
                    found = read_with_model(data, kind, filename, who, today, ask or ask_for_files)
            except attachments.Unreadable as problem:
                return self.send_json(422, {"error": str(problem)})
            except Exception as problem:
                print("Could not read the upload:", type(problem).__name__)
                return self.send_json(500, {"error": "Buddy couldn't read that file. Please try again."})
            return self.send_json(200, {"events": found})

        def change_list(self, list_name, how):
            """Change a list from the app's list screens, as the person the server says is asking."""
            body = self.read_body()
            viewer = str((body or {}).get("user_id") or "") or None
            existing = lists.load_all()
            # A new list made "just for me" is kept under the person's own name for it (see sharing.py).
            if (how == "add" and (body or {}).get("private") is True and list_name not in existing
                    and sharing.is_account(viewer) and not sharing.is_private_key(list_name)
                    and list_name not in sharing.FAMILY_ONLY):
                if list_name in sharing.visible(existing, viewer):
                    return self.send_json(409, {"error": "there's already a list called " + list_name + ". Pick another name"})
                list_name = sharing.private_key(list_name, viewer)
            # A list shared between other people doesn't exist as far as this person is concerned...
            if sharing.is_hidden_from(list_name, viewer, existing):
                if how == "add":
                    # ...but its name is taken, so a new list can't have it.
                    return self.send_json(409, {"error": "that name is already used by a list other people share. "
                                                         "Pick another name"})
                return self.send_json(404, {"error": "no such list"})
            if how == "rename":
                with gateway.TURN_LOCK:
                    try:
                        key, said = sharing.rename(list_name, str((body or {}).get("to") or ""), viewer)
                    except ValueError as problem:
                        return self.send_json(409, {"error": str(problem)})
                return self.send_json(200, {"ok": True, "said": said, "list": key, "label": sharing.label_of(key),
                                            **list_sharing(key, viewer)})
            if how == "share":
                people = (body or {}).get("people")
                if people is not None and not (isinstance(people, list) and all(isinstance(p, str) for p in people)):
                    return self.send_json(400, {"error": "people must be a list of account ids"})
                with gateway.TURN_LOCK:
                    try:
                        key, said = sharing.set_people(list_name, viewer, people)
                    except ValueError as problem:
                        return self.send_json(409, {"error": str(problem)})
                # Making it private, or sharing a private one, can move it to another name it's kept under.
                return self.send_json(200, {"ok": True, "said": said, "list": key, "label": sharing.label_of(key),
                                            **list_sharing(key, viewer)})
            whole_list = {
                "archive-done": lambda: lists.archive_done(list_name),
                "clear": lambda: lists.clear_list(list_name),
                "archive": lambda: lists.set_list_archived(list_name, True),
                "unarchive": lambda: lists.set_list_archived(list_name, False),
            }
            if how == "edit":
                item, text = str((body or {}).get("item") or ""), str((body or {}).get("text") or "")
                if not item.strip() or not text.strip() or len(text) > 200:
                    return self.send_json(400, {"error": "item and text are needed"})
                with gateway.TURN_LOCK:
                    try:
                        said = lists.edit_item(list_name, item, text)
                    except ValueError as problem:
                        return self.send_json(409, {"error": str(problem)})
                return self.send_json(200, {"ok": True, "said": said})
            if how in whole_list:
                if not list_name:
                    return self.send_json(400, {"error": "which list?"})
                with gateway.TURN_LOCK:
                    said = whole_list[how]()
                return self.send_json(200, {"ok": True, "said": said})
            things = (body or {}).get("items")
            if (not list_name or not isinstance(things, list) or not things
                    or not all(isinstance(t, str) and t.strip() and len(t) <= 200 for t in things)):
                return self.send_json(400, {"error": "items must be a list of names"})
            # Waits its turn like a chat message, so it never clashes with Buddy changing the same list.
            with gateway.TURN_LOCK:
                who = str(body.get("by") or "").strip() or None
                if how == "add":
                    is_new = list_name not in lists.load_all()
                    said = lists.add_items(list_name, things, by=who)
                    if is_new:
                        sharing.note_new_list(list_name, viewer, private=body.get("private") is True)
                    list_alerts.note_added(list_name, who, viewer, [lists.as_item(t, list_name)["name"] for t in things])
                    return self.send_json(200, {"ok": True, "said": sharing.with_labels(said, [list_name]), "list": list_name})
                elif how == "tick":
                    said = lists.tick_items(list_name, things, by=who)
                elif how == "untick":
                    said = lists.untick_items(list_name, things)
                else:
                    said = lists.remove_items(list_name, things)
            self.send_json(200, {"ok": True, "said": said})

    host = listen_host()
    if ":" in host:
        # An IPv6 address, such as '::' on Railway, whose private network is IPv6.
        class Server6(ThreadingHTTPServer):
            address_family = socket.AF_INET6
        return Server6((host, port), Door)
    return ThreadingHTTPServer((host, port), Door)


def list_sharing(list_name, viewer):
    """Who a list is for, as the app shows it."""
    people = sharing.people_of(list_name)
    owner = sharing.owner_of(list_name)
    return {
        "shared": "family" if people is None else "me" if people == [viewer] else "people",
        "people": people or [],
        "owner": owner,
        # The owner can change it; for a list nobody owns yet, the family admin.
        "canChange": sharing.can_change(list_name, viewer),
    }


def listen_host():
    """Only this computer, unless WORKER_HOST says otherwise: on Railway, '::' so the app's
    server can reach the door over the project's private network (the secret still guards it)."""
    return os.environ.get("WORKER_HOST", "").strip() or "127.0.0.1"


def start_in_background(port=None):
    """Open the door in a side thread. Used by gateway.py, which runs the scheduled jobs itself."""
    server = make_server(port or int(os.environ.get("WORKER_PORT", PORT)), os.environ.get("WORKER_SECRET", ""))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print("App door open on " + listen_host() + ":" + str(server.server_address[1]))
    return server


def serve(port=None, run_schedule=True):
    """Open the door and, when Telegram is not running, do the scheduled jobs too."""
    family_clock.load_saved()
    server = start_in_background(port)
    try:
        while True:
            if run_schedule:
                try:
                    gateway.run_scheduled_jobs()
                except Exception as problem:
                    print("A scheduled job failed:", type(problem).__name__)
            time.sleep(30)
    except KeyboardInterrupt:
        print("\nStopped.")
        server.shutdown()


if __name__ == "__main__":
    load_dotenv()
    serve()
