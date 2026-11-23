"""Run the agent's check-in right now, whatever the time, so you can see it decide.

The real one runs by itself once a day after 7pm while gateway.py is running.
This calls the model, so it costs a little. Safe to run while the gateway is running.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv

from review import briefing, check_in
from datetime import datetime

load_dotenv()

print("What the agent is shown:")
print("-" * 40)
print(briefing(datetime.now()))
print("-" * 40)

sent_to = check_in()
if sent_to:
    print("It decided to speak, and messaged", sent_to, "person(s). Check your phone.")
else:
    print("It decided there was nothing worth saying, so nobody was messaged.")
