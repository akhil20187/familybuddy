# Family Buddy

A family helper you run yourself. Each person in the family chats privately with **Buddy**, which keeps the family's shared lists, notes, reminders, calendar, meals and school papers. Everything stays on a computer or server you control.

- [How it fits together](#how-it-fits-together)
- [Option 1: Docker on any computer or server (easiest)](#option-1-docker-on-any-computer-or-server-easiest)
- [Option 2: Railway](#option-2-railway)
- [Option 3: Run it from the code on your laptop (for development)](#option-3-run-it-from-the-code-on-your-laptop-for-development)
- [First sign-in](#first-sign-in)
- [Updates: getting new features automatically](#updates-getting-new-features-automatically)
- [Settings reference](#settings-reference)
- [Backups](#backups)
- [Checks](#checks)

---

## How it fits together

| Folder    | What it is | Written in |
|-----------|------------|------------|
| `bot/`    | Buddy itself: its thinking, tools, lists and reminders. | Python |
| `server/` | Sign-in, invite codes, saved chats. Passes each message to the bot and serves the app's screens. | TypeScript (Node) |
| `app/`    | The screens people use. A web app you add to your phone's home screen. | Expo (React Native) |

```
 phone / browser ──► server :3000 ──► bot :8787 (private) 
                        │                 │
                     Postgres        /data volume
                (accounts, chats)  (lists, notes, reminders)
```

Only the server is reachable from outside. The bot listens privately and only answers requests carrying the shared `WORKER_SECRET`.

Two Docker images are published for every change:

| Image | Contents |
|-------|----------|
| `ghcr.io/akhil20187/familybuddy-server` | The server plus the built web app |
| `ghcr.io/akhil20187/familybuddy-bot` | Buddy, with a headless Chrome for browsing |

---

## Option 1: Docker on any computer or server (easiest)

Works on a home server, a NAS, a VPS (Hetzner, DigitalOcean, AWS…), or your own laptop. You need [Docker](https://docs.docker.com/get-docker/) with Compose.

**1. Get the two setup files.** Either clone the repo:

```bash
git clone https://github.com/akhil20187/familybuddy.git
```

```bash
cd familybuddy
```

…or just download `docker-compose.yml` and `.env.example` into an empty folder.

**2. Fill in your settings.**

```bash
cp .env.example .env
```

Open `.env` and fill in `ADMIN_PASSWORD`, then put a different random value in each of `POSTGRES_PASSWORD`, `AUTH_SECRET`, `WORKER_SECRET` and `DATA_KEY`. Make each one with:

```bash
openssl rand -hex 32
```

If people will reach it from the internet, set `PUBLIC_URL` to the real address, e.g. `https://buddy.example.com`.

**3. Start it.**

```bash
docker compose up -d
```

Open http://localhost:3000 (or your `PUBLIC_URL`) and go to [First sign-in](#first-sign-in).

Useful commands:

```bash
docker compose logs -f server bot
```

```bash
docker compose down
```

```bash
docker compose up -d --build
```

The last one builds the images from your local code instead of downloading them.

**Putting it on the internet.** Phones need **https** to add the app to the home screen properly. The simplest ways:
- [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) or [Tailscale Funnel](https://tailscale.com/kb/1223/funnel): no open ports, free https.
- A reverse proxy such as [Caddy](https://caddyserver.com/) in front of port 3000 (`buddy.example.com { reverse_proxy localhost:3000 }`).

**Apple Silicon / ARM:** the server image runs natively; the bot image is amd64-only (Chrome for Linux is only built for amd64), so Docker runs it under emulation. It works, just a little slower.

---

## Option 2: Railway

A one-click Railway template is planned but not published yet (recipe in [`docs/railway-template.md`](docs/railway-template.md)). For now, set it up by hand:

The repo already contains Railway's settings in `.railway/railway.ts`: two services (`server`, `bot`), a Postgres database and a volume for the bot's data.

### 2a. Deploy from GitHub (updates on every push)

1. [Fork](https://github.com/akhil20187/familybuddy/fork) this repo (or use your own copy).
2. In [Railway](https://railway.com), create a **New Project → Deploy from GitHub repo** and pick your fork. Create two services from the same repo:
   - **server**: Settings → Build → Dockerfile path `server/Dockerfile`, watch paths `/server/**` and `/app/**`. Health check path `/`.
   - **bot**: Dockerfile path `bot/Dockerfile`, watch paths `/bot/**`. Health check path `/health`. Add a **Volume** mounted at `/data`.
3. Add a **Postgres** database to the project (**+ New → Database → PostgreSQL**).
4. Set the variables:

   **server**

   | Variable | Value |
   |----------|-------|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
   | `BOT_URL` | `http://bot.railway.internal:8787` |
   | `ADMIN_USERNAME` / `ADMIN_PASSWORD` | your admin sign-in |
   | `AUTH_SECRET`, `DATA_KEY` | long random values |
   | `WORKER_SECRET` | long random value, **same as the bot** |
   | `PUBLIC_URL` | the server's public address, e.g. `https://familybuddy-production.up.railway.app` |

   **bot**

   | Variable | Value |
   |----------|-------|
   | `WORKER_SECRET` | the same value as the server |
   | `PORT` | `8787` (so Railway's health check reaches Buddy) |
   | `FIRECRAWL_API_KEY` | optional, for web search |

5. On the server service, **Settings → Networking → Generate Domain**. Use that address as `PUBLIC_URL`.

If you fork, change `github("akhil20187/familybuddy", …)` in `.railway/railway.ts` to your own repo name.

From now on, every push to `main` redeploys only the parts that changed (see [Updates](#updates-getting-new-features-automatically)).

### 2b. Deploy the ready-made images

Instead of building on Railway, create each service with **+ New → Docker Image** and enter `ghcr.io/akhil20187/familybuddy-server:latest` or `ghcr.io/akhil20187/familybuddy-bot:latest`. Set the same variables as above. Builds are then done once on GitHub, and Railway just pulls the image. To update, redeploy the service (Railway pulls the newest `:latest`).

---

## Option 3: Run it from the code on your laptop (for development)

You need Python 3.13, Node 22 and Postgres.

```bash
createdb familybuddy
```

**1. Bot**

```bash
cd bot
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

Create `bot/.env` with `WORKER_SECRET=` and a long random value (`openssl rand -hex 32`). Then:

```bash
.venv/bin/python web_door.py
```

Or run `gateway.py` instead to have Telegram as well (needs `TELEGRAM_BOT_TOKEN` and `TELEGRAM_ALLOWED_IDS` in `bot/.env`). Gmail via Composio is also laptop-only: see `bot/composio_connect.py`.

**2. Server**

```bash
cd server
cp .env.example .env
```

Fill in `server/.env`, using the same `WORKER_SECRET` as the bot. Then:

```bash
npm install && npm start
```

**3. App.** Build the screens once; the server then serves them at http://localhost:3000.

```bash
cd app && npm install && npm run build:web
```

While you're changing screens, use `npx expo start --web` instead, and set `APP_ORIGIN=http://localhost:8081` in `server/.env`.

---

## First sign-in

1. Open the app and sign in with `ADMIN_USERNAME` / `ADMIN_PASSWORD`.
2. Choose the AI model and paste its key in the app (Claude, OpenAI, Google Gemini, OpenRouter, Sarvam, or a local model). The key is stored scrambled with `DATA_KEY` and handed to the bot privately.
3. Open **Invites** and send each family member their link.
4. On a phone, open the link in Safari/Chrome and choose **Add to Home Screen**.
5. Each person turns on notifications in **Me → Notifications**, on each phone or computer they want them on.

### Notifications

Buddy can buzz your phone or computer: when it answers after you've left, when it needs a Yes or No, for reminders, birthdays, anniversaries and events, and when a family paper is about to run out. Each person chooses what they get and sets quiet hours (10pm to 7am to start with).

- Works in Chrome, Edge, Firefox and Safari, even with Buddy closed.
- **iPhone and iPad:** add Buddy to the home screen first (iOS 16.4 or newer), open it from there, then turn notifications on in Me.
- The address must start with `https://` (Railway's does). Nothing else to set up: the server makes its own keys the first time.
- Clocks are set by themselves: each person's quiet hours follow their own phone or computer, and Buddy (reminders, birthdays, the morning list) follows the family admin's. To pick the family's time zone by hand instead, set `TZ` (for example `TZ=Asia/Kolkata`) on both the server and the bot.

### The family calendar on your phone

Anyone in the family can see the family calendar in their phone's own calendar app (iPhone, Google Calendar, Outlook), named after the family ("Sharma Family"). Open **Calendar → See this on your phone's calendar**, tap **Get my calendar link**, then the button for your calendar app. What's added in Family Buddy then shows up there by itself. It only goes one way: events added on the phone don't come back.

- Every family event, school event, birthday and anniversary, from the last 3 months to a year ahead. Private events show only as "Busy". Places and addresses, and notes and class links, stay off phones unless the admin turns them on for everyone (**Show places and addresses**, **Show notes and class links**).
- Times follow the family's time zone, from the admin's phone (or `TZ`, if set).
- Google checks for changes every few hours; iPhone as often as you set it.
- Each person has their own private link. Don't share it: anyone with it can see the calendar. You can replace your link, and the admin can see everyone's and turn any of them off; the admin and the link's owner usually get a note if a link is used by a new calendar app or far more often than usual.
- Family Buddy never writes the links into its own logs, but your hosting's request logs (Railway's HTTP logs, or a proxy in front of a home server) can record them. Keep access to those logs to the admin.
- Phones fetch the calendar from your server, so it only works when Family Buddy is on the internet with `PUBLIC_URL` set (Railway is). It won't work while it only runs at home.

### Private and shared lists

A list can be for the whole family, just you, or you and people you pick: use "Who can see this" at the top of a list, or ask Buddy ("start a private list of gift ideas", "share it with Priya"). Nobody else sees a private list, Buddy included. Whoever made a list decides; lists from before this, which nobody owns yet, only the family admin can change. The groceries always stay with the family.

Two people can each have a private list with the same name (say, both a "To-do"), and neither learns about the other's. Family and shared lists need names of their own. Rename a list with **Rename** on its page, or ask Buddy ("rename the trip list to Goa trip"); the same people can do that as can change who sees it, and the groceries keep their name.

---

## Updates: getting new features automatically

The pipeline is:

```
 you push to main ──► GitHub Actions builds both images ──► GHCR (:latest)
                                                              │
                         Railway (2a) rebuilds from GitHub ◄──┼──► Watchtower pulls :latest
                                                              │     on your Docker server
```

**1. Images are built for you.** `.github/workflows/publish-images.yml` runs on every push to `main` and publishes:
- `:latest`: always the newest `main`
- `:sha-abc1234`: that exact commit, for rolling back
- `:1.2.0` and `:1.2`: when you push a version tag (`git tag v1.2.0 && git push --tags`)

You can also run it by hand from the **Actions** tab.

> **One-time step:** after the first run, open your GitHub profile → **Packages** → `familybuddy-server` and `familybuddy-bot` → **Package settings → Change visibility → Public**, so others can pull them without logging in. (Or keep them private and run `docker login ghcr.io` on each server.)

**2. Each install updates itself.**
- **Docker Compose (Option 1):** the `watchtower` service checks GHCR every hour (`UPDATE_EVERY_SECONDS`) and restarts the server and bot on the new image. It never touches the database. Your data lives in volumes and is kept. To update right now:
  ```bash
  docker compose pull && docker compose up -d
  ```
- **Railway from GitHub (2a):** Railway rebuilds and redeploys on every push to `main`, only the services whose folders changed. It switches over only once the health check passes, so a broken build doesn't take the app down.
- **Railway from images (2b):** redeploy the service, or add a deploy step to the workflow using the [Railway CLI](https://docs.railway.com/guides/cli) with a `RAILWAY_TOKEN` secret.

**Want control over when updates land?** Set `IMAGE_TAG=1.2` in `.env` to stay on a version line, or a full version (`1.2.0`) to freeze it. Then only tagged releases reach those installs, while `:latest` keeps following `main`.

**Rolling back:** set `IMAGE_TAG=sha-abc1234` (any earlier commit) and run `docker compose up -d`. On Railway, pick an earlier deployment and choose **Redeploy**.

Database changes are applied automatically: the server creates or updates its tables when it starts.

---

## Settings reference

**Server**

| Variable | Needed | What it does |
|----------|--------|--------------|
| `DATABASE_URL` | yes | Postgres connection string |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | yes | The admin sign-in. Change the password and restart to change it. |
| `ADMIN_SETUP_CODE` | no | Instead of `ADMIN_PASSWORD`: a long random code (`openssl rand -hex 32`). The admin opens `PUBLIC_URL/setup/<code>` once and picks their own name and password; after that the link stops working. Used by the hosted sign-up (`signup/`). If `ADMIN_PASSWORD` is set as well, it still wins on every restart. |
| `FAMILY_NAME` | no | The family's name, shown in the app as "<name> Buddy" ("The Raos" shows as "Raos Buddy"). Saved only the first time the server starts; after that the family changes it in the app, under Me. The hosted sign-up fills it in from its form. |
| `AUTH_SECRET` | yes | Signs sign-in sessions |
| `WORKER_SECRET` | yes | Shared with the bot; only the server can talk to the bot |
| `DATA_KEY` | recommended | 64 hex characters; scrambles AI keys in the database. Losing it means re-entering keys. |
| `PUBLIC_URL` | yes on a server | Where people open the app; used in invite links and phone calendar links |
| `APP_ORIGIN` | no | Defaults to `PUBLIC_URL`. Set to `http://localhost:8081` while developing with Expo. |
| `BOT_URL` | no | Default `http://127.0.0.1:8787` |
| `PORT` | no | Default `3000` |
| `TZ` | no | Only to choose the family's time zone by hand, like `Asia/Kolkata`. Otherwise the admin's phone or computer sets it. |

**Bot**

| Variable | Needed | What it does |
|----------|--------|--------------|
| `WORKER_SECRET` | yes | Same as the server |
| `BUDDY_DATA_DIR` | set in the image | Where Buddy keeps its files (`/data`) |
| `FIRECRAWL_API_KEY` | no | Web search |
| `MODEL_PROVIDER`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `SARVAM_API_KEY`, `AI_EFFORT` | no | Only used until a model is chosen in the app. `MODEL_PROVIDER` is one of `claude`, `openai`, `google`, `openrouter`, `sarvam`, `local`. `AI_EFFORT` (how hard the model thinks) is `low`, `medium` or `high`; leave it out for the model's default. |
| `TZ` | no | Same as the server's. Leave it as UTC to follow the admin's phone or computer. |

---

## Backups

**The easy way: in the app.** Sign in as the admin and open **Me → Backup**.

- **Download everything** saves one file (`family-buddy-backup-<date>.tar.gz`) with all of the family's things: accounts, chats, photos, family papers, and Buddy's lists, notes, reminders and calendar. Keep it private: anyone with the file can read the family's chats and papers.
- **Erase everything…** (a small link at the bottom of Backup) deletes everything except the admin. It offers to download a copy first, and you type ERASE to confirm.
- **Import from a backup…** (the same link, on a Family Buddy with nobody in it yet) brings a family in from a backup file. Everyone then signs in with their usual username and password.

**Moving to another server:** download everything on the old one; set up the new one (any option above); sign in there as its admin; open Me → Backup → Import from a backup…, and pick the file. To go back to an older backup on the same server: download a copy of now, erase everything, then import the older file.

Good to know:
- Saved AI keys and website logins stay scrambled in the file. If the new server has a different `DATA_KEY`, the app says so after importing, and you type them in again (if you already set an AI key on the new server, it's kept). Copy `DATA_KEY` across too to avoid that.
- If the web address changes, people add the app to their home screen again from the new address, and turn notifications and the phone calendar on again there.
- The file is a normal `.tar.gz` that any unzip tool opens. If your computer unzipped it into a `.tar` by itself, that imports fine too.

**By hand.** Two things hold the family's data:
- **Postgres**: accounts, chats, photos, papers.
  ```bash
  docker compose exec db pg_dump -U familybuddy familybuddy > backup.sql
  ```
- **The bot's `/data` volume**: lists, notes, reminders.
  ```bash
  docker compose cp bot:/data ./bot-data-backup
  ```

Also keep a copy of your `.env` (especially `DATA_KEY`) somewhere safe. On Railway, turn on volume and database backups in each service's settings.

---

## Hosted sign-up (pilot)

`signup/` is a small separate service for **"we host it for you"**: a family fills in a form, we approve them by hand, and their own Family Buddy is made for them in a Railway workspace kept only for families. Their admin gets an email with a one-time sign-in link. See [`signup/README.md`](signup/README.md).

---

## Checks

```bash
cd bot && .venv/bin/python -m pytest -q
```

```bash
cd server && npm test
```

```bash
cd app && npm run typecheck
```

```bash
cd signup && npm test
```

## Licence

AGPL-3.0. If you run a changed version for other people, you must share your changes.
