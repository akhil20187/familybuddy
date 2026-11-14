"""Lesson 3: close the loop.

When the model asks for a tool, we run it and send the result back.
We keep going round until the model has a reply for us.

The list here lives only in memory, so it is forgotten when the script ends.
Lesson 4 saves it to a file.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from model import ask_model

# The grocery list. Just a plain Python list for now.
shopping = []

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


def add_items(items):
    """The real action. It changes the list and reports what it did."""
    shopping.extend(items)
    return "Added: " + ", ".join(items) + ". The list now has " + str(len(shopping)) + " items."


messages = [{"role": "user", "content": "we're out of milk and eggs"}]

round_number = 0
while True:
    round_number += 1
    response = ask_model(messages, tools=[add_items_tool])

    # Keep the model's reply in the conversation, so it remembers what it asked.
    messages.append({"role": "assistant", "content": response.content})

    # If the model is not asking for a tool, it has its final reply. Stop.
    if response.stop_reason != "tool_use":
        print("Round", round_number, ": model replied")
        break

    # Otherwise run every tool it asked for and collect the results.
    results = []
    for block in response.content:
        if block.type == "tool_use":
            print("Round", round_number, ": model asked for", block.name, block.input)
            outcome = add_items(block.input["items"])
            results.append({
                "type": "tool_result",
                "tool_use_id": block.id,  # ties this result to that request
                "content": outcome,
            })

    # Send the results back to the model, then go round again.
    messages.append({"role": "user", "content": results})

print()
for block in response.content:
    if block.type == "text":
        print("Agent:", block.text)

print()
print("What is really in the list:", shopping)
