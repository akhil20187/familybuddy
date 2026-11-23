"""The bot's private door for the family app.

Only the app's server talks to it. It listens on this computer alone
(127.0.0.1), and every request except /health must carry the secret from
.env (WORKER_SECRET) in the X-Worker-Secret header.

  POST /message      {"chat_id": "app:<id>", "name": "...", "user_id": "...", "text": "..."}  ->  {"reply": "..."}
  GET  /outbox?after=N                                       ->  {"items": [...]}  reminders and routines for app chats
  GET  /health                                               ->  {"ok": true}

Run it alone with:  .venv/bin/python web_door.py     (gateway.py also opens it when WORKER_SECRET is set)
"""

import hmac
import json
import os
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

from dotenv import load_dotenv

import ai_settings
import deliver
import gateway
import lists
import memory
from model import ask_model

PORT = 8787
MAX_TEXT = 4000
MAX_BODY = 64_000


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

        def read_body(self):
            """The request's JSON body, or None if it is missing, too big or not JSON."""
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length < 0 or length > MAX_BODY:
                    return None
                body = json.loads(self.rfile.read(length) or b"{}")
            except ValueError:
                return None
            return body if isinstance(body, dict) else None

        def do_GET(self):
            address = urlparse(self.path)
            if address.path == "/health":
                return self.send_json(200, {"ok": True, "ai_version": ai_settings.version})
            if not self.allowed():
                return
            if address.path == "/outbox":
                try:
                    after = int(parse_qs(address.query).get("after", ["0"])[0])
                except ValueError:
                    return self.send_json(400, {"error": "after must be a number"})
                return self.send_json(200, {"items": deliver.outbox_since(after)})
            if address.path == "/lists":
                return self.send_json(200, {"lists": lists.summary()})
            if address.path.startswith("/lists/"):
                name = lists.tidy(unquote(address.path[len("/lists/"):]))
                return self.send_json(200, {"name": name, "items": lists.full_items(name)})
            if address.path == "/notes":
                return self.send_json(200, {"notes": memory.notes()})
            self.send_json(404, {"error": "no such page"})

        def do_PUT(self):
            if not self.allowed():
                return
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
            match = re.fullmatch(r"/lists/([^/]+)/(add|remove|tick|untick|archive-done|clear|archive|unarchive|edit)", address)
            if match:
                return self.change_list(lists.tidy(unquote(match.group(1))), match.group(2))
            if address != "/message":
                return self.send_json(404, {"error": "no such page"})
            body = self.read_body()
            try:
                chat_id, name = str(body["chat_id"]), str(body["name"]).strip() or "Someone"
                user_id, text = str(body["user_id"]), str(body["text"]).strip()
            except (KeyError, TypeError):
                return self.send_json(400, {"error": "bad message"})
            if not deliver.is_app_chat(chat_id):
                return self.send_json(400, {"error": "chat_id must start with app:"})
            if not text or len(text) > MAX_TEXT:
                return self.send_json(400, {"error": "text must be 1 to " + str(MAX_TEXT) + " characters"})
            try:
                answer = gateway.answer_text(chat_id, name, user_id, text, ask=ask or ask_model)
            except Exception as problem:
                print("The door could not answer:", type(problem).__name__)
                return self.send_json(500, {"error": "Something went wrong on my side. Please try again."})
            # The reply also waits in the outbox. If the server stopped waiting because this took
            # long, it still collects the reply from there; the number stops it being added twice.
            number = deliver.send_message(chat_id, answer) if answer else None
            self.send_json(200, {"reply": answer or "", "outbox_id": number})

        def change_list(self, list_name, how):
            """Change a list from the app's list screens."""
            body = self.read_body()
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
                    said = lists.add_items(list_name, things, by=who)
                elif how == "tick":
                    said = lists.tick_items(list_name, things, by=who)
                elif how == "untick":
                    said = lists.untick_items(list_name, things)
                else:
                    said = lists.remove_items(list_name, things)
            self.send_json(200, {"ok": True, "said": said})

    return ThreadingHTTPServer(("127.0.0.1", port), Door)


def start_in_background(port=None):
    """Open the door in a side thread. Used by gateway.py, which runs the scheduled jobs itself."""
    server = make_server(port or int(os.environ.get("WORKER_PORT", PORT)), os.environ.get("WORKER_SECRET", ""))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print("App door open on 127.0.0.1:" + str(server.server_address[1]))
    return server


def serve(port=None, run_schedule=True):
    """Open the door and, when Telegram is not running, do the scheduled jobs too."""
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
