# Family Buddy hosted sign-up (pilot)

For families who don't want to run anything themselves. A family fills in a form, you approve them by hand, and their **own** Family Buddy (server, Buddy, database and disk) is made for them. Their admin gets an email with a one-time link to pick their password. Nothing is shared between families.

```
 family fills in the form, picking their address ──► waiting ──► you press "Approve and make it" on /admin
                                                   │
                     Railway API: deploy the Family Buddy template into the families' workspace
                     with a fresh ADMIN_SETUP_CODE (every other secret is made by the template)
                                                   │
                     (optional) add name.fambuddy.app and its DNS records on Vercel
                                                   │
                     wait until the family's Family Buddy answers, then email the admin
                     https://<their address>/setup/<code>   (works once)
```

- **No payments yet.** Approving by hand stands in for that during the pilot.
- **The sign-up holds no family data.** Only the email, family name, status and address. Each family's lists, chats and keys live only in their own Family Buddy.
- **Swappable host.** Everything host-specific is in `src/hosts/`. Railway is `src/hosts/railway.ts`; another host (such as agent37) only has to make a Family Buddy, give back its address, and remove it (`src/hosts/types.ts`).

## Pages

| Address | Who | What |
|---------|-----|------|
| `/` | everyone | The Family Buddy website (`public/landing.html`). Its buttons go to `/signup`. |
| `/signup` | families | The sign-up form. The family picks their address (`raos` → `raos.fambuddy.app`), and the form says as they type whether it's free. |
| `/check-address?name=` | the form | Whether an address is free: well formed, not kept for us (like `www` or `admin`), and not held by a family that's waiting, being made or ready |
| `/admin/` | you (sign in with `OPERATOR_PASSWORD`; there's a Sign out button) | Totals at the top (waiting, families live, people, active this week, messages this week), then every sign-up with its number of people and when it was last used (counts only, never names or chats), and buttons to approve, decline, try again, send the email again, remove, and "New sign-in link" (emails the family's admin a fresh one-time link when they've forgotten their password) |

## Setting it up on Railway

1. **A workspace only for families.** Railway → New workspace (Hobby allows 50 projects, Pro 100). Note its id, and make a **workspace token** for it (Workspace settings → Tokens).
2. **The template.** Publish the Family Buddy template as in [`docs/railway-template.md`](../docs/railway-template.md), including the `ADMIN_SETUP_CODE` variable, and note its code.
3. **The sign-up itself.** In *your own* workspace (not the families' one), make a project with a Postgres database and a service from this repo with Dockerfile path `signup/Dockerfile`. Fill in the settings from [`.env.example`](.env.example). Then give it the main address: in Railway, Settings → Networking → Custom Domain → `fambuddy.app`. Railway shows two records; add both in Vercel (Domains → fambuddy.app → DNS Records): an `ALIAS` record for `@` pointing at the Railway address it shows (Vercel doesn't allow a `CNAME` on the root), and the `TXT` record. The domain stays registered on Vercel; only its DNS points at Railway. Set `PUBLIC_URL=https://fambuddy.app`.
4. **Email.** Make a [Resend](https://resend.com) account, verify the domain you send from, and set `RESEND_API_KEY` and `MAIL_FROM`. Until then, emails are printed in the service's log.
5. **Family addresses (optional).** To give families `name.fambuddy.app`, set `FAMILY_DOMAIN=fambuddy.app` and a `VERCEL_TOKEN` that can edit that domain's DNS. If a family's address doesn't come up within 15 minutes, their Railway address is used instead, so nobody is stuck.

## Staging and production

Two copies of the sign-up, as two **environments** of the same Railway project (Railway → project → Environments → New environment). Each has its own database, settings and address, so test sign-ups never mix with real families.

| | Staging | Production |
|---|---|---|
| Sign-up address | `staging.fambuddy.app` | `fambuddy.app` |
| Sign-up runs | the newest code on the `staging` branch (service source: this GitHub repo, branch `staging`, Dockerfile `signup/Dockerfile`) | the released image `ghcr.io/akhil20187/familybuddy-signup:<version>`, auto-updating to new minor versions |
| Families it makes | test families only (yours), on the newest staging build: `FAMILY_IMAGE_TAG=staging`, `FAMILY_PROJECT_PREFIX=staging-` | real families, on the released version the template names |
| Family addresses | Railway's own (leave `FAMILY_DOMAIN` empty) | `name.fambuddy.app` |
| Email | log only, or Resend with a test sender | Resend |

**How a change reaches families:**

```
 merge to staging ──► images :staging built ──► staging sign-up redeploys; redeploy your staging family to try it
        │
   it works? ──► merge staging into main ──► tag v1.x.y ──► images :1.x.y built ──► production sign-up and every real family update themselves
```

Staging families pick up a new `:staging` build when they're redeployed (Railway → the family's project → Redeploy). Real families only ever get tagged versions.

## Settings

| Variable | Needed | What it does |
|----------|--------|--------------|
| `DATABASE_URL` | yes | The sign-up's own Postgres |
| `PUBLIC_URL` | yes on a server | Where the form is opened; changes on `/admin` are only accepted from here |
| `OPERATOR_PASSWORD` | yes | Password for `/admin`, at least 12 characters. Changing it signs everyone out |
| `OPERATOR_EMAIL` | no | Gets an email for each new sign-up |
| `RAILWAY_TOKEN` | to make families | Workspace token for the families' workspace. Without it the sign-up still collects sign-ups, but approving one says Railway isn't connected yet |
| `RAILWAY_WORKSPACE_ID` | with the token | The families' workspace |
| `RAILWAY_TEMPLATE_CODE` | with the token | The Family Buddy template: its code, or its id from railway.com/workspace/templates/<id> if it isn't published |
| `FAMILY_IMAGE_TAG` | staging only | Run families on this image tag, like `staging` (the newest build from the `staging` branch), instead of the released version |
| `FAMILY_PROJECT_PREFIX` | staging only | Put in front of each family's Railway project name, like `staging-` |
| `FAMILY_DOMAIN` | no | Gives families `name.<domain>` |
| `VERCEL_TOKEN`, `VERCEL_TEAM_ID` | with `FAMILY_DOMAIN` | To add each family's DNS records on Vercel |
| `RESEND_API_KEY`, `MAIL_FROM` | for real email | Without the key, emails are printed in the log |
| `PORT` | no | Default `3100` |

## Running it on a laptop

```bash
cd signup && npm install && cp .env.example .env
```

```bash
npm run dev
```

## Checks

```bash
cd signup && npm test && npm run typecheck
```

The checks use a local Postgres database called `familybuddy_signup_test` (or `TEST_DATABASE_URL`). They never call Railway, Vercel or Resend.
