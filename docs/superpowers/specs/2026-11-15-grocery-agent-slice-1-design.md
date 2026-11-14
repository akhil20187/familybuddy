# Grocery list agent: slice 1 design
## Why we are doing this
Akhilesh wants to become strong at building his own agents, not only at using other people's. The long-term project is a family agent on WhatsApp that tracks groceries, schedules and reminders. Slice 1 is the smallest piece that teaches the core of every agent: the loop.
## What slice 1 is
A program on the laptop that you chat with by typing in the terminal. It keeps one grocery list correct.

```
You:   we're out of milk and eggs
Agent: Added milk and eggs. The list now has 2 items.
You:   what's on the list?
Agent: Milk, eggs.
You:   bought the milk
Agent: Removed milk. Eggs is still on the list.
```
## Goals
- You can explain every line of the code in your own words.
  
- The list is still there after you close and reopen the program.
  
- It handles everyday phrasing ("we ran out of", "got the", "do we need rice?"), not only exact commands.
  
- The code that talks to the model lives in one small, separate place, so switching later to OpenAI, OpenRouter or an open-source model means changing that one place and nothing else.
  
## Not in this slice
WhatsApp, the family group, photos, voice notes, reminders, Google Sheets, a mobile app, a remote computer. Each becomes its own later slice.
## What would make this a failure
Working code that you cannot explain. If that happens we slow down, even if it means building less.
## Ways we considered
| Way | Trade-off |
| --- | --- |
| **A. Write the loop ourselves** (chosen) | Slowest to reach WhatsApp, but nothing is hidden |
| B. Use a ready-made kit that contains the loop | Less code, but hides the part we want to learn |
| C. Install Hermes and configure it | Fastest working bot, but teaches settings, not building |

Akhilesh picked A. Hermes stays as our reference to compare against.
## How it works
Three parts:

1. **The model**: {==Claude, reached through its API==}{>>I should later be able to switch to I should later be able to switch to OpenAI, OpenRouter, or any open-source models as well.<<}{id="c1" by="user" at="2026-11-14T20:42:18.600Z"} (the paid way for a program to talk to Claude). It reads your message and decides what to do.
  
2. **The tools**: three small actions the model may ask for: add an item, remove an item, show the list.
  
3. **The loop**: our code. It sends your message to the model, runs whichever tool the model asks for, sends the result back, and repeats until the model has a reply for you.
  

The list is saved in one small file on the laptop (`groceries.json`).
## Claude's calls (correct me if you disagree)
- **Python** as the programming language: it reads close to plain English, and Hermes uses it, so comparing is easier.
  
- **A file, not a database**, for the list. One list for one person does not need more.
  
- **Terminal chat only.** No screen design in this slice.
  
## How we learn as we build
Six short lessons. Each one goes: a diagram, then the code, then you run it, then you tell me back what it does.

1. Send one message to the model and get a reply.
  
2. Describe one tool to the model and watch it ask to use it.
  
3. Close the loop: run the tool and send the result back.
  
4. Add the other two tools and save the list to a file.
  
5. Try to break it with tricky messages, and fix what breaks.
  
6. Read the same loop inside Hermes and spot what they added.
  
## What you need to do yourself
- Create an API key (a secret password that lets our program use Claude) in the Claude Console and add a few dollars of credit. You paste the key into a private file on your laptop; I never see or type it.
  
## Done means
All six lessons finished, the example chat above works, and the list survives a restart.

---
comments:
  c2:
    body: "Yes, and I've added it as a goal (see the suggested line under Goals). My one pushback: we keep the model code in one separate place now, but we only connect Claude in this slice. Wiring up three providers before the loop works is extra work that teaches nothing new. Once slice 1 runs, swapping in OpenAI or OpenRouter is a short lesson of its own, and lesson 6 will show how Hermes handles many providers."
    by: Claude
    at: "2026-11-14T20:50:00.000Z"
    re: c1
