# First slice: private chats with Buddy in a web app

Date: 23 Nov 2026 · Approved by the owner in chat ("Yes, build it")
Parent plan: `docs/plans/2026-11-21-familybuddy-app-plan.md` (revision 3.2)

## Why

The owner wants the family to stop using Buddy only through Telegram. The first step is a web app, which can be added to the home screen of an iPhone or iPad, where each person talks to Buddy privately. It runs on the owner's own computer, so the family's data stays with them.

## What it does

- **Admin sign-in.** The admin signs in with `ADMIN_USERNAME` and `ADMIN_PASSWORD` from `.env`.
- **Invites.** The admin makes invite codes. Each code works once and lasts 7 days, and comes with a link.
- **Joining.** A family member opens the link (or types the code), picks a username, types their name and sets their own password. They then stay signed in for a year, and every use pushes that back.
- **Private chats.** Each person has one private chat with Buddy. Buddy keeps one shared set of lists, notes and reminders for the whole family, exactly as it does now.
- **Reminders.** A reminder or routine set from the app appears as a Buddy message in that person's chat. Phone notifications come later.

## Not in this slice

- Group chats.
- Phone notifications.
- A separate lists screen (lists work through chat for now).
- Admin password reset.
- Putting it online on Railway (the owner adds Railway and keys when needed).
- Yes/No buttons in the app. For now, steps that need a Yes are only available in Telegram, and Buddy says so in the app.
- Photos and files in the app.

## Folders (owner's rule: bot and frontend stay apart)

```
bot/     the existing Python bot, moved as-is, plus a private door the server talks to
server/  TypeScript: sign-in, invites, messages, Postgres
app/     Expo (React Native) app, built for the web for now
```

## Approaches considered

1. **The server calls the bot over a private door, with a shared secret.** *(picked)* This is the parent plan's design. The bot stays the same Python program and Telegram keeps working.
2. **Rewrite the bot's logic in TypeScript inside the server.** Rejected: it means rewriting about 30 files and 480 checks for no gain.
3. **The bot serves the app directly, with no TypeScript server.** Rejected: it mixes the bot with sign-in and web hosting, which breaks the owner's "keep it separate" rule and the parent plan.

## How a message travels

app → `POST /api/messages` on the server → `POST /message` on the bot (with a `X-Worker-Secret` header) → the bot's existing `reply()` → back.

The chat id is `app:<userId>`, so the bot keeps each person's history separate from Telegram's.

Reminders and routines go out the other way:
- For a chat id starting `app:`, the bot puts the message in an outbox.
- The server collects the outbox every 15 seconds and adds each message to that person's chat.

## Builder's calls (owner can change)

- **Server stack:** Hono, Drizzle and Better Auth with the username plugin. Each user also gets a hidden email, `<username>@familybuddy.local`, because Better Auth needs one.
- **Invite codes:** 8 letters and digits, with look-alike characters (0/O, 1/I/L) left out, shown as `XXXX-XXXX`.
- **Database:** while developing, the Postgres already on the laptop (`familybuddy` and `familybuddy_test`). Docker comes in the install step later.
- **Bot door:** Python's own small web server (no new add-ons), listening only on `127.0.0.1:8787`.
- **Look:** the Look F colours and type from the design canvas (cream `#FBF9F4`, red `#C8392B`, Inter Tight).
