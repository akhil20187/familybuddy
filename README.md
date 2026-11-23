# Family Buddy

A family helper you run yourself. Each person chats privately with Buddy, which keeps the family's shared lists, notes and reminders. Your family's data stays on your own computer or server.

The project has three parts, each in its own folder:

| Folder    | What it is | Written in |
|-----------|------------|------------|
| `bot/`    | Buddy itself: its thinking, tools, lists and reminders. Also talks to Telegram. | Python |
| `server/` | Sign-in, invite codes and saved chats. It passes each message to the bot. | TypeScript |
| `app/`    | The screens people use. For now it's a web app you add to your iPhone or iPad home screen. | Expo (React Native) |

A message goes app → server → bot → server → app. The bot listens only on this computer, behind a secret (`WORKER_SECRET`), so only the server can reach it.

## Running it on your laptop

You need Postgres running, plus a database: `createdb familybuddy`.

1. **Bot.** In `bot/.env`, add `WORKER_SECRET=` with a long random value (`openssl rand -hex 32`). Then:
   ```bash
   cd bot && .venv/bin/python web_door.py
   ```
   Or run `gateway.py` instead to have Telegram and the app at the same time.
2. **Server.** Copy `server/.env.example` to `server/.env` and fill it in. Use the same `WORKER_SECRET` as the bot. Then:
   ```bash
   cd server && npm install && npm start
   ```
3. **App.** Build the screens once; the server then serves them at http://localhost:3000.
   ```bash
   cd app && npm install && npm run build:web
   ```
   While you're changing screens, use `npx expo start --web` instead. Set `APP_ORIGIN=http://localhost:8081` in `server/.env` for that.

Sign in with `ADMIN_USERNAME` / `ADMIN_PASSWORD` from `server/.env`, open **Invites**, and send each family member their link.

## Checks

```bash
cd bot && .venv/bin/python -m pytest -q
cd server && npm test
cd app && npm run typecheck
```

## Licence

AGPL-3.0.
