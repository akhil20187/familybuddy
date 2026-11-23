"""A pretend electricity-bill website, to practise browser use on.

It runs only on this laptop and holds nothing real. The email, the password and the
bill are all made up. It behaves like a small real site: a sign-in page, a wrong-password
message, and a bill page you can only reach after signing in.

Start it:   .venv/bin/python practice_site.py
Then open:  http://127.0.0.1:8765
"""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

PORT = 8765
# Made-up sign-in details for this pretend site only.
EMAIL = "asha@example.com"
PASSWORD = "mango-pickle-42"
BILL = {"amount": "Rs 2,480", "due": "28 November 2026", "units": "312 units", "account": "EL-4455"}

STYLE = (
    "<style>body{font-family:system-ui,sans-serif;max-width:420px;margin:60px auto;padding:0 16px;color:#222}"
    "label{display:block;margin:14px 0 4px}input{width:100%;padding:10px;font-size:16px;box-sizing:border-box}"
    "button,a.button{margin-top:18px;padding:10px 18px;font-size:16px;background:#0a6;color:#fff;border:0;"
    "border-radius:6px;text-decoration:none;display:inline-block;cursor:pointer}"
    ".error{color:#b00;margin-top:12px}table{border-collapse:collapse;margin-top:12px}"
    "td{padding:6px 14px 6px 0}</style>"
)


def page(title, body):
    return ("<!doctype html><html lang='en'><head><meta charset='utf-8'><title>" + title + "</title>"
            + STYLE + "</head><body><h1>Brightline Electricity</h1>" + body + "</body></html>")


def sign_in_page(error=""):
    return page("Sign in", (
        "<h2>Sign in</h2><form method='post' action='/sign-in'>"
        "<label for='email'>Email</label><input id='email' name='email' type='email' autocomplete='username'>"
        "<label for='password'>Password</label>"
        "<input id='password' name='password' type='password' autocomplete='current-password'>"
        "<button type='submit'>Sign in</button></form>"
        + ("<p class='error' role='alert'>" + error + "</p>" if error else "")
    ))


def bill_page():
    return page("Your bill", (
        "<h2>Your bill</h2><p>Signed in as " + EMAIL + "</p><table>"
        "<tr><td>Account</td><td>" + BILL["account"] + "</td></tr>"
        "<tr><td>Used this month</td><td>" + BILL["units"] + "</td></tr>"
        "<tr><td>Amount due</td><td><b>" + BILL["amount"] + "</b></td></tr>"
        "<tr><td>Pay by</td><td><b>" + BILL["due"] + "</b></td></tr></table>"
        "<a class='button' href='/sign-out'>Sign out</a>"
    ))


class Site(BaseHTTPRequestHandler):
    def send_page(self, words, cookie=None):
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        if cookie is not None:
            self.send_header("Set-Cookie", "signed_in=" + cookie + "; Path=/; HttpOnly")
        self.end_headers()
        self.wfile.write(words.encode())

    def go_to(self, where, cookie=None):
        self.send_response(303)
        self.send_header("Location", where)
        if cookie is not None:
            self.send_header("Set-Cookie", "signed_in=" + cookie + "; Path=/; HttpOnly")
        self.end_headers()

    def signed_in(self):
        return "signed_in=yes" in (self.headers.get("Cookie") or "")

    def do_GET(self):
        if self.path == "/sign-out":
            return self.go_to("/", cookie="no")
        if self.path == "/bill":
            return self.send_page(bill_page()) if self.signed_in() else self.go_to("/")
        if self.signed_in():
            return self.go_to("/bill")
        self.send_page(sign_in_page())

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        sent = parse_qs(self.rfile.read(length).decode())
        if sent.get("email", [""])[0].strip().lower() == EMAIL and sent.get("password", [""])[0] == PASSWORD:
            return self.go_to("/bill", cookie="yes")
        self.send_page(sign_in_page("That email or password is not right."))

    def log_message(self, *args):
        pass  # Stay quiet in the terminal.


def main():
    print("Pretend bill site running at http://127.0.0.1:" + str(PORT) + "  (Ctrl+C to stop)")
    ThreadingHTTPServer(("127.0.0.1", PORT), Site).serve_forever()


if __name__ == "__main__":
    main()
