"""Send the morning summary right now, whatever the time, so you can see it.

The real one goes out by itself after 8am while gateway.py is running.
This script is only for trying it out. It is safe to run while the gateway is running.
"""

import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv

from reminders import due_summary
from telegram import allowed_ids, send_message

load_dotenv()

text = due_summary(date.today())
if not text:
    print("Nothing is due in the next week, so there is no summary to send.")
else:
    for person in allowed_ids():
        send_message(person, text)
    print("Sent this to", len(allowed_ids()), "person(s):")
    print()
    print(text)
