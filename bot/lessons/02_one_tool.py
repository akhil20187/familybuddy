"""Lesson 2: describe one tool to the model and watch it ask to use it.

Nothing gets added to any list in this lesson. We only look at what the
model asks for.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from model import ask_model

# A tool is described to the model in three parts:
#   name         - what the model calls it
#   description  - when to use it, in plain words (the model reads this)
#   input_schema - what information the tool needs, and in what shape
add_items_tool = {
    "name": "add_items",
    "description": (
        "Add one or more items to the family grocery list. Use when someone "
        "says they are out of something or need to buy it."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "items": {"type": "string"},
                "description": "The grocery items to add, one per entry.",
            }
        },
        "required": ["items"],
    },
}

messages = [{"role": "user", "content": "we're out of milk and eggs"}]

response = ask_model(messages, tools=[add_items_tool])

# Why did the model stop? "tool_use" means: I want you to run a tool for me.
print("Why the model stopped:", response.stop_reason)
print()

# Look at each block in the reply and say what kind it is.
for block in response.content:
    print("Block type:", block.type)
    if block.type == "text":
        print("  Text:", block.text)
    if block.type == "tool_use":
        print("  Tool it wants:", block.name)
        print("  With this input:", block.input)
