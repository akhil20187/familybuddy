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
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from dotenv import load_dotenv

import deliver
import gateway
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

        def do_GET(self):
            address = urlparse(self.path)
            if address.path == "/health":
                return self.send_json(200, {"ok": True})
            if not self.allowed():
                return
            if address.path == "/outbox":
                try:
                    after = int(parse_qs(address.query).get("after", ["0"])[0])
                except ValueError:
                    return self.send_json(400, {"error": "after must be a number"})
                return self.send_json(200, {"items": deliver.outbox_since(after)})
            self.send_json(404, {"error": "no such page"})

        def do_POST(self):
            if not self.allowed():
                return
            if urlparse(self.path).path != "/message":
                return self.send_json(404, {"error": "no such page"})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length > MAX_BODY:
                    return self.send_json(400, {"error": "message too big"})
                body = json.loads(self.rfile.read(length) or b"{}")
                chat_id, name = str(body["chat_id"]), str(body["name"]).strip() or "Someone"
                user_id, text = str(body["user_id"]), str(body["text"]).strip()
            except (ValueError, KeyError, TypeError):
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
