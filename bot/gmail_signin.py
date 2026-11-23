"""Sign in to Gmail once, so the bot can read mail. Run it yourself on the laptop:

    .venv/bin/python gmail_signin.py

Your browser opens on Google's own sign-in page. You sign in there and press Allow.
The password goes to Google only: this program and the bot never see it. Google then
hands back a pass that allows reading mail and nothing else, and it is saved in
gmail_token.json, a private file that is never saved to git.

To take the access away again: delete gmail_token.json, or remove the app at
https://myaccount.google.com/permissions
"""

import os
import sys

import gmail_server


def main():
    if not os.path.isfile(gmail_server.CLIENT_FILE):
        print("First put the file from Google here, with this exact name:")
        print("  " + gmail_server.CLIENT_FILE)
        sys.exit(1)

    from google_auth_oauthlib.flow import InstalledAppFlow

    flow = InstalledAppFlow.from_client_secrets_file(gmail_server.CLIENT_FILE, gmail_server.SCOPES)
    # Opens the browser, and waits on this laptop for Google to send you back.
    creds = flow.run_local_server(port=0)
    gmail_server.save_token(creds)

    # A check that says nothing private: only how many emails Gmail says there are.
    profile = gmail_server.connect().users().getProfile(userId="me").execute()
    print("Connected, read only. Gmail says the mailbox holds",
          profile.get("messagesTotal", "?"), "emails.")


if __name__ == "__main__":
    main()
