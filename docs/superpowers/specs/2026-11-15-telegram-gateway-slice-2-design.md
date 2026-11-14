# Telegram gateway: slice 2 design and lessons

## Why we are doing this

The grocery agent works, but only Akhilesh can use it, and only in a terminal. This slice lets the family message it from their phones. Telegram comes first because it is quick and risk-free; WhatsApp follows as its own slice once the idea is understood.

## The one new idea: a gateway

A gateway is a small piece of code that receives a chat message, hands it to our loop, and sends the reply back. The loop, the tools and the list do not change.

```
Phone (Telegram)  <->  Telegram's servers  <->  gateway on the laptop  <->  agent loop
```

## What slice 2 is

- You message a Telegram bot from your phone: "we're out of milk". It answers, and the same grocery list changes.
- Family members you allow can message it too. Everyone shares one list.
- In a family group, it answers only when someone mentions it by name.

## Goals

- You can explain how a message gets from your phone to the loop and back.
- Each person's chat is remembered separately, but the grocery list is shared.
- Strangers who find the bot get no answer.
- The Telegram code lives in one file, so WhatsApp later means adding one file, not rewriting.

## Not in this slice

WhatsApp, voice notes, photos, reminders, a computer that is always on. The bot only answers while the program is running on the laptop.

## What would make this a failure

- The bot answers a stranger, or sends every group message to Claude.
- Working code Akhilesh cannot explain.

## Ways we considered

| Way | Trade-off |
|---|---|
| **A. Talk to Telegram directly** (chosen) | About 40 lines we write ourselves; every step is visible |
| B. Use a ready-made Telegram library | Less code, but hides how messages arrive |
| C. Install Hermes's gateway | Works out of the box, but teaches settings, not building |

Chosen: A, for the same reason as slice 1. Akhilesh handed this choice to Claude.

## How it works

1. **The bot.** Telegram has an official helper called BotFather. You chat with it, and it gives you a bot and a token (a secret password for controlling that bot).
2. **Asking for messages.** Our gateway repeatedly asks Telegram "any new messages for my bot?". Telegram holds the question open until one arrives. This is called long polling. It works from a laptop with no public web address.
3. **Passing them on.** For each message, the gateway checks the sender is allowed, adds the text to that chat's conversation, calls the same `reply()` from `agent.py`, and sends the answer back.

## Claude's calls (correct me if you disagree)

- **Chat memory lives in the program's memory.** Restarting the program forgets the conversations, but not the grocery list. Saving chats is a later slice.
- **Allowed people are listed in `.env`** by their Telegram ID (a number Telegram gives each account). Anyone else is ignored silently.
- **The agent is told who is speaking**, so it can say "Priya added milk".
- **A small library called `requests`** is used for talking to Telegram over the web. It is the standard, well-known choice.

## Lessons

Each one goes: diagram, code, you run it, you explain it back.

1. Create the bot with BotFather and put its token in `.env`.
2. A practice script that prints any message you send the bot. Nothing replies yet.
3. An echo bot: it repeats back whatever you send.
4. The real gateway: messages go through the agent loop, with a separate conversation per chat.
5. The allowed list: your ID gets answers, everyone else gets silence. Then add a family member.
6. The family group: add the bot, and it answers only when mentioned.
7. Read how Hermes's gateway does the same thing, and pick slice 3.

## What you need to do yourself

- Install Telegram on your phone if you don't have it.
- Chat with BotFather to create the bot, and paste the token into `.env`. I never see or type it.

## Done means

You add milk from your phone, a family member asks what's on the list from theirs and sees milk, a stranger gets no reply, and in the group the bot stays quiet unless mentioned.
