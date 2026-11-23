"""Memory, step 1: the bot reads notes you typed by hand.

First make a file called memory.md in the project folder, one fact per line.
Then run this with a question in quotes, for example:

    .venv/bin/python lessons/08_memory_by_hand.py "what should I cook tonight?"

It shows you the notes the model is given, then the model's answer.
Try it once with memory.md empty and once with facts in it, and compare.
This calls the model, so it costs a little. It changes nothing.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import memory
from model import ask_model, briefing

question = " ".join(sys.argv[1:]) or "What should I cook for dinner tonight?"

print("Notes the model is given:")
print("-" * 40)
print(memory.as_text() or "(none: memory.md is missing or empty)")
print("-" * 40)
print("You:  ", question)

messages = [{"role": "user", "content": question}]
messages.append(briefing(messages))  # the time and the notes travel with the question
response = ask_model(messages)
print("Agent:", "".join(block.text for block in response.content if block.type == "text").strip())
