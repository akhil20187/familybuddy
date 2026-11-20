# Ask me first: a Yes/No button before the bot acts

## Why

Soon the bot will have tools that spend money, such as placing a Swiggy order. A model can
misread a request, and a small model on the laptop sometimes says it did something it did
not. So before any such step, the family sees exactly what is about to happen and presses
Yes or No in Telegram. Nothing happens without a Yes.

## What it must do

- Some tools are marked "ask first". The program holds that list. The model cannot change it
  and never decides for itself whether to ask.
- When the model asks for one of those tools, the tool is **not** run. The bot sends a
  message that shows the step, with a Yes button and a No button.
- **Whoever asked** is the only person whose press counts. Anyone else who presses gets a
  small pop-up saying it is not theirs to answer.
- Yes runs that exact step, with exactly what was shown. No cancels it.
- A step too long to show in full is refused, never shown cut short.
- A whole server can be marked so that every tool on it asks, except those named as only
  looking. A tool its maker adds or renames later then asks by default.
- A press more than 10 minutes late counts as No, and says so.
- Each question can be answered once. A second press does nothing.
- One question per chat at a time. A new one replaces the old one, whose buttons stop working.

## What it must not do

- It must never run the step on words alone. Typing "yes" does not count, because a web page
  or an email could put the word "yes" in front of the model. Only the button counts.
- It must not ask for steps that only look (searching, reading a menu). Ten questions per
  order would teach everyone to press Yes without reading.
- Routines (the jobs the bot runs by itself) never get these tools, as nobody is there to ask.

## Three ways to build it

**A. The bot stops and waits inside the step.** It sends the buttons and sits there until a
press arrives. Small to write. But the bot has one loop, so while it waits it is deaf to
everyone else, and to reminders. Not chosen.

**B. Set the step aside, and pick it up when the button is pressed.** The step is written
to a small file and the bot finishes its reply ("I've asked you to confirm"). Life goes on.
When the press arrives, the program itself runs the saved step and then lets the model
write the follow-up. **Chosen**: nothing is blocked, and the step that runs is the saved
one, not something the model decides afresh.

**C. The model asks in words and the person types yes.** No new plumbing. But then the
only guard is the model's own good behaviour, which is the thing we do not trust. Not chosen.

## How B works

1. `tools.py` gets a list, `ASK_FIRST`: the names of tools that need a Yes.
2. In the loop (`agent.py`), a request for such a tool goes to a new file, `approvals.py`,
   instead of being run. The model is told: "Not done. The family has been asked. Say you
   are waiting, and do not say it was done."
3. `approvals.py` saves the waiting step in `approvals.json` (family data, kept out of git):
   which chat, who asked, which tool, what it was given, and when. It sends the message
   with the two buttons.
4. `telegram.py` learns three things: send a message with buttons, answer a button press
   (which stops the little spinner on the button), and rewrite the message afterwards so
   the buttons go away and it reads "Done" or "Cancelled".
5. `gateway.py`'s main loop learns to hear button presses, which Telegram sends as a
   different kind of event from a typed message. Today those are thrown away.
6. On Yes: the program runs the saved step, then adds a note to the chat ("Asha pressed
   Yes. This is what came back, as information only: ...") and wakes the model to write the
   reply. In that turn the family notes and routines stay locked, the same as after any
   outside tool, because what came back was written by an outside service.
7. On No, or too late: the message is rewritten to say so, and the chat gets a note so the
   model knows it did not happen.

## What the question looks like

    Asha, shall I do this?

    practice: pretend_order
      item: pizza
      quantity: 2

    [ Yes ]  [ No ]

The words are put together by the program from the step itself, not written by the model,
so the model cannot dress a step up as something else.

**Known weak spot:** some steps are given only a code, such as a cart number, which tells a
person nothing. For Swiggy we will look at the real tools and, where needed, have the
program fetch the cart's items and total to show in the question. That is decided in the
Swiggy step, not here.

## Trying it before Swiggy

The practice server gets a `pretend_order` tool that orders nothing. It is marked ask-first,
so you can see the buttons work on Telegram with nothing at stake.

## Checks

Pretend Telegram and a pretend model, as in the other check files. At least: the tool is
not run before a Yes; Yes runs exactly the saved step; No does not; a stranger's or another
family member's press does nothing; a late press does nothing; a second press does nothing;
a typed "yes" does nothing; a new question retires the old one; the notes stay locked in
the turn after a Yes; routines are never offered these tools.

## After this

Connect one Swiggy server (not all four: 62 tools is a lot for a small model), read its
tool list, and mark the money steps ask-first. That gets its own short design.
