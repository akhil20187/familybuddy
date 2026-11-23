"""Connect Gmail through Composio, once. Run it yourself on the laptop:

    .venv/bin/python composio_connect.py

Before this, paste your Composio key into .env on the line that starts COMPOSIO_API_KEY=

Your browser opens a Composio page that sends you to Google's own sign-in. You sign in
there and press Allow. The password goes to Google only. Composio keeps the pass Google
hands back; this laptop never holds it.

Google's page will list more than reading, because Composio's Gmail app asks for
everything it could ever need. What limits the bot to reading is the short list of
tools in composio_gmail_server.py, which Composio enforces.

To take the access away again: remove the connection in Composio's dashboard, or remove
Composio at https://myaccount.google.com/permissions
"""

import sys
import webbrowser

import composio_gmail_server as gmail

WAIT_SECONDS = 300


def main():
    try:
        session = gmail.open_session()
    except Exception as problem:
        print("Could not reach Composio:", type(problem).__name__)
        print("Check the " + gmail.KEY_NAME + " line in .env.")
        sys.exit(1)

    request = session.authorize("gmail")
    if request.redirect_url:
        print("Opening your browser. If nothing opens, paste this address into it:")
        print("  " + request.redirect_url)
        webbrowser.open(request.redirect_url)
        print("Waiting up to", WAIT_SECONDS // 60, "minutes for you to press Allow...")
        request.wait_for_connection(timeout=WAIT_SECONDS)

    # A check that shows nothing private: only whether Gmail answered.
    gmail.ask(session, gmail.SEARCH_TOOL, {"query": "newer_than:30d", "max_results": 1,
                                           "include_payload": False, "verbose": False})
    print("Connected. Gmail answered through Composio. The bot can search and read, nothing else.")


if __name__ == "__main__":
    main()
