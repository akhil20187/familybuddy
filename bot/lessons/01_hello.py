"""Lesson 1: send one message to the model and print its reply."""

import sys
from pathlib import Path

# Let this script find model.py, which lives one folder up.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from model import ask_model

# A conversation is a list of messages. Each has a role (who is speaking)
# and content (what they said). Here there is just one, from us.
messages = [{"role": "user", "content": "Say hello in five words."}]

response = ask_model(messages)

# The reply comes back as a list of blocks. We print the ones that are text.
for block in response.content:
    if block.type == "text":
        print(block.text)
