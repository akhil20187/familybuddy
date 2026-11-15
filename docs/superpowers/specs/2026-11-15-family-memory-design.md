# Family memory: design
## What we are building and why
The bot should always know the lasting facts about the family: how many people, who they are, and their health and food preferences. Today it knows none of this unless someone repeats it in every chat.
## The approach you picked
**A. One notes file in plain sentences, always shown to the model.**

Considered and not chosen:

- **A form per person** (fixed boxes for age, diet, allergies). Real facts don't fit boxes, and our code never reads them, only the model does.
  
- **Search-based memory** (what Mem0 and similar do). Built for thousands of facts. For one family it adds moving parts and can miss an allergy at the wrong moment.
  
## How it works
**The file.** `memory.md` in the project folder. One fact per line, plain sentences:

```
Family of 4: Akhilesh, Priya, Aarav (9), Dadi (72).
Dadi: diabetic, avoids sugar and white rice.
Aarav: allergic to peanuts.
```

You can open and edit it by hand at any time. The bot re-reads it on every message, so a hand edit takes effect straight away. It is kept out of git, like your lists.

**Reading.** Every time we call the model, the notes are added to its standing instructions (the "system prompt"), with a number in front of each line. So the model sees them in every chat, in the terminal, on Telegram, and in the 7pm check-in.

**Writing.** Two new tools:

- `remember(fact, replaces)`: adds a line. If `replaces` is a line number, the new fact takes that line's place. This is how a changed fact is handled ("Dadi can have rice again") without leaving the old one behind.
  
- `forget(number)`: removes a line.
  

Both answer with a plain sentence, like the list tools do.

**When it saves.** The instructions will say:

- Save lasting facts about the family: people, health, food, standing preferences.
  
- Don't save things that belong on a list (items, tasks, bills) or one-off things ("we have guests on Friday").
  
- Save when asked, and also on its own judgement when someone mentions a lasting fact. Always say what it saved.
  
- If a new fact disagrees with an old line, replace the old line instead of adding a second one.
  
## Limits and safety
- **A size limit: 40 lines, 200 letters per line.** When full, the tool says so and the model must replace or remove something. The limit is on purpose: it keeps every chat cheap, and it forces the question "is this worth keeping?".
  
- **Only family members' words get saved.** The instructions say never to save anything that came from a web page. This matters because whatever is in memory is trusted in every later chat.
  
- **The 7pm check-in can read the notes but not change them.** Nobody is watching it run.
  
- **Privacy.** Health details sit in a plain file on your laptop and are sent to the AI model with every chat.
  
## Not in this slice
- Keeping the chat itself across restarts.
  
- Long chats growing forever.
  
- Recording who said each fact and when.
  
- Searching memory.
  
## How we build it (so you learn the idea in two steps)
1. **Reading only.** You type two or three lines into `memory.md` by hand. We make the bot read it. You ask "what should I cook for Dadi?" and see the difference. No tools yet.
  
2. **Writing.** We add `remember` and `forget`, so the bot keeps the file up to date itself.
  

Each step: automatic checks first with a pretend model, then a try with the real model on a copy, then you try it from your phone.
## Files touched
- New: `memory.py` (reads and changes the file; knows nothing about AI), `tests/test_memory.py`, `lessons/08_memory_by_hand.py`.
  
- Changed: `model.py` (adds the notes to the instructions), `tools.py` (two new tools), `.gitignore`, `conftest.py`.

## Changes made while building

- **Notes are pointed at by their words, not a line number.** Numbers shift when a line is removed, so a number could silently land on the wrong fact. So the tools are `remember(fact, replaces)` where `replaces` is the old note's wording, and `forget(note)`.
- **The notes and the time are not in the standing instructions.** The Claude API needs those instructions to stay exactly the same for a whole conversation. So each turn we add a short note inside the conversation with the time, plus the family notes whenever they have changed since the last copy shown.
