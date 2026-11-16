"""Sarvam, step 1: one call to a different AI model.

First paste your Sarvam key into the .env file, after SARVAM_API_KEY=
Then run:

    .venv/bin/python lessons/10_sarvam_hello.py

It sends one question to Sarvam and prints the reply. It changes nothing.
"""

import os
import sys

from dotenv import load_dotenv
from sarvamai import SarvamAI

# Read the .env file so the secret key becomes available to this program.
load_dotenv()
key = os.environ.get("SARVAM_API_KEY")
if not key:
    sys.exit("No Sarvam key found. Paste your key into the .env file after SARVAM_API_KEY=")

client = SarvamAI(api_subscription_key=key)

response = client.chat.completions(
    model="sarvam-105b-conversations",
    messages=[{"role": "user", "content": "Say hello to a family in one short sentence."}],
)
print(response.choices[0].message.content)
