# Working on Family Buddy

Notes for coding agents (Claude Code, Codex, Cursor…) working in this repository.

> `bot/AGENTS.md` is **not** for you: it is Buddy's own personality prompt, loaded by the bot at run time. Only change it when the task is about how Buddy talks or behaves.
> `app/AGENTS.md` has extra rules for the Expo app; read it before touching `app/`.

## Layout

| Folder | What | Checks |
|--------|------|--------|
| `bot/` | Buddy (Python) | `cd bot && .venv/bin/python -m pytest -q` |
| `server/` | Sign-in, chats, API, serves the web app (TypeScript) | `cd server && npm test` |
| `app/` | The screens (Expo / React Native web) | `cd app && npm run typecheck` |
| `signup/` | The hosted sign-up: makes a Family Buddy per family (TypeScript) | `cd signup && npm test && npm run typecheck` |

Run the checks for every folder you changed before saying the work is done.

How it's shipped: `server/Dockerfile` and `bot/Dockerfile` (built from the repo root), `docker-compose.yml`, `.railway/railway.ts`, and `.github/workflows/publish-images.yml`. Setup docs: `README.md` and `docs/railway-template.md`. If you add a setting (environment variable), add it to `server/.env.example` or the bot docs, `.env.example`, `docker-compose.yml`, the settings table in `README.md` and the template variables in `docs/railway-template.md`.

## Releasing: always tag a version

People run Family Buddy from the Docker images on GHCR. Installs from the Railway template **only update when a new version tag appears**; pushes to `main` alone don't reach them. So every change that should reach people needs a version tag.

**When:** after your change is merged into `main` (or pushed there, when the user asked for that), and it changes what people run: anything under `bot/`, `server/`, `app/` or `signup/`, or the Dockerfiles. Docs-only or CI-only changes don't need a tag.

**Which number** (we use [semantic versioning](https://semver.org), `vMAJOR.MINOR.PATCH`):

| Change | Bump | Example |
|--------|------|---------|
| Bug fix, small tweak, wording | patch | `v1.4.2` → `v1.4.3` |
| New feature or screen, works without anyone doing anything | minor | `v1.4.3` → `v1.5.0` |
| Needs people to act by hand (new required setting, data moved, breaking change) | major | `v1.5.0` → `v2.0.0` |

A **major** bump is not installed automatically (template installs follow minor updates only), so only use it when it's needed, and tell the user exactly what people must do.

**How:**

```bash
git fetch origin main --tags
git describe --tags --abbrev=0 origin/main     # the current version
git tag -a v1.5.0 origin/main -m "v1.5.0: <one line about what changed>"
git push origin v1.5.0
```

- Tag the commit on `main`, never a feature branch, and never move or delete a tag that's already pushed: make a new one instead.
- The tag starts `Publish images`, which builds `familybuddy-server`, `familybuddy-bot` and `familybuddy-signup` with tags `1.5.0` and `1.5`. Check the run went green (GitHub → Actions) and tell the user the new version number.
- If you can't push tags in your environment, give the user the commands above with the right number filled in.

## House style

- Plain words in user-facing text, comments and docs: write for a family, not for engineers.
- The family's data must never be baked into an image or committed: see `.gitignore` and `.dockerignore`.
- Licence is AGPL-3.0.
