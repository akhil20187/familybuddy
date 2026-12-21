# Railway template: how it's set up

This is the recipe for the public **Deploy on Railway** template. Anyone clicks the button, types an admin password, and gets their own Family Buddy: server, bot, Postgres and a disk, with every secret made for them.

The template uses the ready-made GHCR images instead of building from GitHub. That makes deploys take seconds instead of building Chrome on every install, nobody needs to fork the repo, and Railway can **update the images automatically** (Railway only auto-updates Docker Hub and GHCR images, not GitHub repo sources).

## Before you start

1. The `Publish images` GitHub Action has run at least once and is green.
2. Both packages are **public**: GitHub → your profile → Packages → `familybuddy-server` / `familybuddy-bot` → Package settings → Change visibility → Public.
3. There is a version tag, so the images have version numbers Railway can follow:
   ```bash
   git tag v1.0.0 && git push origin v1.0.0
   ```
   From then on, every release is another tag (`v1.1.0`, `v1.2.0`…). Pushes to `main` without a tag only update `:latest`, which template installs don't follow.

## Creating the template

Railway dashboard → Workspace settings → **Templates → New Template**. Add three services, named exactly like this, because the variables refer to each other by name.

### `Postgres`

Add Railway's own PostgreSQL database (Add New → Database → PostgreSQL). Nothing to change.

### `bot`

| Setting | Value |
|---------|-------|
| Source | Docker image `ghcr.io/akhil20187/familybuddy-bot:1.0.0` |
| Volume | mount path `/data` |
| Health check path | `/health` |
| Public networking | **off** (only the server talks to it) |
| Auto updates | on, policy **minor** (follows `1.x` releases) |

Variables:

| Name | Value | Notes |
|------|-------|-------|
| `WORKER_SECRET` | `${{server.WORKER_SECRET}}` | shared with the server |
| `PORT` | `8787` | so the health check reaches Buddy |
| `FIRECRAWL_API_KEY` | *(empty)* | optional: "Lets Buddy search the web. Get a key at firecrawl.dev" |
| `TZ` | `${{server.TZ}}` | the same clock as the server |

### `server`

| Setting | Value |
|---------|-------|
| Source | Docker image `ghcr.io/akhil20187/familybuddy-server:1.0.0` |
| Health check path | `/` |
| Public networking | **on** (HTTP), so it gets a `*.up.railway.app` address |
| Auto updates | on, policy **minor** |

Variables:

| Name | Value | Notes |
|------|-------|-------|
| `ADMIN_USERNAME` | `admin` | |
| `ADMIN_PASSWORD` | *(empty, required)* | "The password you'll sign in with" |
| `ADMIN_SETUP_CODE` | *(empty, optional)* | "Leave empty." The hosted sign-up fills it in (and takes `ADMIN_PASSWORD` out) so the family's admin picks their own password from a one-time link. |
| `FAMILY_NAME` | *(empty, optional)* | "Your family's name, like Sharma. You can change it later in the app." The hosted sign-up fills it in from its form. |
| `AUTH_SECRET` | `${{secret(64, "abcdef0123456789")}}` | made at deploy time |
| `WORKER_SECRET` | `${{secret(64, "abcdef0123456789")}}` | made at deploy time |
| `DATA_KEY` | `${{secret(64, "abcdef0123456789")}}` | must be 64 hex characters |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` | |
| `BOT_URL` | `http://${{bot.RAILWAY_PRIVATE_DOMAIN}}:8787` | private network, never public |
| `PUBLIC_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` | used in invite links and phone calendar links |
| `TZ` | `UTC` | "Leave as UTC to follow the admin's phone. Or set your time zone, like Asia/Kolkata." |

Click **Create Template**. Then on the Templates page, **Publish** it: give it a description, category (e.g. *Other* / *AI*) and paste the template README below. Deploy it once from scratch yourself to check it works; Railway asks you to confirm that before publishing.

You get a template code such as `AbC123`. Put it in the button in the main `README.md`:

```markdown
[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/new/template/AbC123?utm_medium=integration&utm_source=button&utm_campaign=familybuddy)
```

**Shortcut:** if your own `familybuddy` Railway project is already set up like this, open it → Settings → **Generate Template from Project**, or run `railway templates create --project familybuddy`. Then check each variable against the tables above, because your project's real secrets must be swapped for `${{secret(...)}}`.

## The hosted sign-up uses this template too

The sign-up in `signup/` makes each family's Family Buddy from this same template, through Railway's API. It needs two things from it: the services named exactly `server`, `bot` and `Postgres`, and the `ADMIN_SETUP_CODE` variable above (the sign-up also sets `FAMILY_NAME`, whether or not the template lists it). Images must be at least the version that added the one-time sign-in link.

## How updates reach people who deployed the template

```
 git tag v1.3.0 && git push --tags
        │
        ▼
 GitHub Action builds  familybuddy-server:1.3.0  and  familybuddy-bot:1.3.0  on GHCR
        │
        ▼
 Every template install with auto-updates on (policy "minor") sees 1.3.0 > 1.2.0
 and redeploys in its maintenance window. Data in Postgres and /data is kept.
```

- `minor` takes `1.x.y` releases but never jumps to `2.0.0`. Use a major version bump only for changes that need people to do something by hand, and say what in the release notes.
- Each install can set its own update schedule and maintenance window in the service settings, or turn updates off.
- The server updates its own database tables when it starts, so no manual migration step is needed.

## Template README (paste into Railway when publishing)

> **Family Buddy**: a private family helper you run yourself. Each person chats with Buddy, which keeps the family's shared lists, notes, reminders, calendar, meals and school papers.
>
> **What you get:** the app server (public), Buddy the bot (private), a Postgres database and a disk for Buddy's files. All secrets are generated for you.
>
> **After deploying:**
> 1. Open the server's public address and sign in as `admin` with the password you chose.
> 2. Choose an AI model and paste its key (Claude, OpenAI, Google Gemini, OpenRouter, Sarvam, or your own).
> 3. Open **Invites** and send each family member their link. On a phone, open it and choose *Add to Home Screen*.
>
> Updates arrive automatically. Source and docs: https://github.com/akhil20187/familybuddy
