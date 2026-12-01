// The family calendar on people's phones: each grown-up gets their own private link to it
// (an .ics "subscribed calendar" that iPhone, Google Calendar and Outlook all read).
//
// Google and Outlook can't send a password with a subscribed calendar, so the link is the key:
// - one link per person, so one can be cancelled without breaking everyone else's;
// - 32 random bytes, which can't be guessed; an address that keeps trying wrong links is turned away;
// - each link shows which calendar app last used it and when, and the admin and the link's owner
//   get a note if a link is used by a new calendar app or far more often than a calendar app would;
// - places, notes and class links are left out unless the admin turns them on (two switches:
//   places and addresses, and notes and class links), so a leaked link shows little;
// - private events show only as "Busy".
import { createHash, randomBytes } from "node:crypto";
import type { Context, Hono } from "hono";
import type pg from "pg";
import { botGet } from "./bot.js";
import type { Config } from "./config.js";
import { buildCalendar, type SavedEvent } from "./ics.js";
import { familyTimeZone, isTimeZone, type Notifier } from "./push.js";

type Me = { id: string; name: string; role: string };

export async function createCalendarLinkTables(pool: pg.Pool) {
  await pool.query(`
    -- One private calendar link per grown-up (see calendarLinks.ts). Gone with the person.
    CREATE TABLE IF NOT EXISTS calendar_links (
      user_id       text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      token         text UNIQUE NOT NULL,
      created_at    timestamptz NOT NULL DEFAULT now(),
      last_used_at  timestamptz,
      last_app      text,
      apps          text[] NOT NULL DEFAULT '{}',
      hour_start    timestamptz,
      hour_count    integer NOT NULL DEFAULT 0,
      warned_at     timestamptz
    );
    -- Links that were cancelled or replaced. Phones keep asking for them for a while; they're
    -- told the link is gone, without counting as someone guessing.
    CREATE TABLE IF NOT EXISTS calendar_links_gone (
      token_hash  text PRIMARY KEY,
      gone_at     timestamptz NOT NULL DEFAULT now()
    );
  `);
}

/** More checks than this in an hour, and the admin is told: calendar apps check far less often. */
export const BUSY_PER_HOUR = 60;
/** Wrong links from one address in 15 minutes before it's turned away. */
const MAX_WRONG = 20;
const WRONG_WINDOW_MS = 15 * 60 * 1000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Which calendar app is asking, from what it says about itself. */
export function appName(userAgent: string): string {
  if (/microsoft|outlook|exchange/i.test(userAgent)) return "Outlook";
  if (/google/i.test(userAgent)) return "Google Calendar";
  if (/iphone|ipad|ios|mac ?os|darwin|dataaccessd|calendaragent|cfnetwork/i.test(userAgent)) return "Apple Calendar";
  if (/mozilla/i.test(userAgent)) return "a web browser";
  return "another calendar app";
}

export function calendarLinkRoutes(
  app: Hono,
  deps: { pool: pg.Pool; config: Config; whoIs: (c: Context) => Promise<Me | null>; notifier: Notifier; now: () => Date },
) {
  const { pool, config, whoIs, notifier, now } = deps;
  const needSignIn = (c: Context) => c.json({ error: "Please sign in." }, 401);
  const feedUrl = (token: string) => `${config.publicUrl.replace(/\/$/, "")}/cal/${token}.ics`;
  // Phones can only reach the link if the server is on the internet.
  const reachable = !/^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(config.publicUrl);

  const linkInfo = (row: any) => {
    const url = feedUrl(row.token);
    const webcal = url.replace(/^https?:\/\//, "webcal://");
    return {
      url,
      webcal,
      google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      lastApp: row.last_app,
    };
  };

  /** What the admin chose to show on phones. (An older setting, "details", meant both.) */
  async function shown(): Promise<{ places: boolean; notes: boolean }> {
    const { rows } = await pool.query(`SELECT value FROM settings WHERE key = 'calendar_feed'`);
    const v = rows[0]?.value ?? {};
    return { places: v.places === true || v.details === true, notes: v.notes === true || v.details === true };
  }

  // ---- My own link ----
  app.get("/api/calendar-link", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    const { rows } = await pool.query(`SELECT * FROM calendar_links WHERE user_id = $1`, [me.id]);
    return c.json({ link: rows[0] ? linkInfo(rows[0]) : null, reachable, ...(await shown()) });
  });

  /** Make my link, or replace it: the old one stops working at once. */
  app.post("/api/calendar-link", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    const token = randomBytes(32).toString("base64url");
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const old = await db.query(`DELETE FROM calendar_links WHERE user_id = $1 RETURNING token`, [me.id]);
      if (old.rows[0]) await db.query(`INSERT INTO calendar_links_gone (token_hash) VALUES ($1) ON CONFLICT DO NOTHING`, [hash(old.rows[0].token)]);
      const { rows } = await db.query(`INSERT INTO calendar_links (user_id, token) VALUES ($1, $2) RETURNING *`, [me.id, token]);
      await db.query("COMMIT");
      return c.json({ link: linkInfo(rows[0]), reachable, ...(await shown()) }, 201);
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
  });

  async function cancel(userId: string) {
    const { rows } = await pool.query(`DELETE FROM calendar_links WHERE user_id = $1 RETURNING token`, [userId]);
    if (rows[0]) await pool.query(`INSERT INTO calendar_links_gone (token_hash) VALUES ($1) ON CONFLICT DO NOTHING`, [hash(rows[0].token)]);
    return rows.length > 0;
  }

  app.post("/api/calendar-link/remove", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    await cancel(me.id);
    return c.json({ ok: true });
  });

  // ---- The admin: everyone's links, and what the calendar shows ----
  async function admin(c: Context): Promise<Me | Response> {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    if (me.role !== "admin") return c.json({ error: "Only the family admin can do this." }, 403);
    return me;
  }

  app.get("/api/calendar-links", async (c) => {
    const me = await admin(c);
    if (me instanceof Response) return me;
    const { rows } = await pool.query(
      `SELECT l.user_id, u.name, l.created_at, l.last_used_at, l.last_app, l.apps
         FROM calendar_links l JOIN "user" u ON u.id = l.user_id ORDER BY u."createdAt"`,
    );
    return c.json(
      rows.map((r) => ({ userId: r.user_id, name: r.name, createdAt: r.created_at, lastUsedAt: r.last_used_at, lastApp: r.last_app, apps: r.apps })),
    );
  });

  app.post("/api/calendar-links/:userId/remove", async (c) => {
    const me = await admin(c);
    if (me instanceof Response) return me;
    if (!(await cancel(c.req.param("userId")))) return c.json({ error: "That link is already off." }, 404);
    return c.json({ ok: true });
  });

  app.get("/api/calendar-feed", async (c) => {
    if (!(await whoIs(c))) return needSignIn(c);
    return c.json(await shown());
  });

  app.put("/api/calendar-feed", async (c) => {
    const me = await admin(c);
    if (me instanceof Response) return me;
    const b = await c.req.json().catch(() => ({}));
    // Only what was sent changes: one switch at a time.
    const current = await shown();
    const value = {
      places: typeof b?.places === "boolean" ? b.places : current.places,
      notes: typeof b?.notes === "boolean" ? b.notes : current.notes,
    };
    await pool.query(
      `INSERT INTO settings (key, value) VALUES ('calendar_feed', $1) ON CONFLICT (key) DO UPDATE SET value = $1`,
      [JSON.stringify(value)],
    );
    return c.json(value);
  });

  // ---- The calendar itself, as phones fetch it ----
  const wrong = new Map<string, number[]>();
  const wrongFrom = (address: string, at: number) => {
    const list = (wrong.get(address) ?? []).filter((t) => at - t < WRONG_WINDOW_MS);
    wrong.set(address, list);
    return list;
  };

  /** Tell the admin(s) and the link's owner about something odd with a link. */
  async function nudge(userId: string, text: (forOwner: boolean) => string) {
    const { rows } = await pool.query(`SELECT id FROM "user" WHERE role = 'admin' OR id = $1`, [userId]);
    for (const r of rows) {
      await notifier
        .notify(r.id, { kind: "events", title: "Family calendar link", body: text(r.id === userId), url: "/calendar/phone", tag: `calendar-link-${userId}` })
        .catch(() => {});
    }
  }

  async function noteUse(row: any, appUsed: string) {
    const at = now();
    const newHour = !row.hour_start || at.getTime() - new Date(row.hour_start).getTime() >= 3_600_000;
    const count = newHour ? 1 : row.hour_count + 1;
    const newApp = row.apps.length > 0 && !row.apps.includes(appUsed);
    const tooOften = count > BUSY_PER_HOUR && (!row.warned_at || at.getTime() - new Date(row.warned_at).getTime() > 86_400_000);
    await pool.query(
      `UPDATE calendar_links SET last_used_at = $2, last_app = $3,
         apps = CASE WHEN $3 = ANY(apps) THEN apps ELSE array_append(apps, $3) END,
         hour_start = $4, hour_count = $5, warned_at = CASE WHEN $6 THEN $2 ELSE warned_at END
       WHERE user_id = $1`,
      [row.user_id, at, appUsed, newHour ? at : row.hour_start, count, tooOften],
    );
    const owner = row.name as string;
    if (newApp) {
      await nudge(row.user_id, (mine) =>
        mine
          ? `Your phone-calendar link was just used by ${appUsed} for the first time. If that wasn't you, replace the link in Calendar → Phone calendar.`
          : `${owner}'s phone-calendar link was just used by ${appUsed} for the first time. If that wasn't ${owner}, cancel the link in Calendar → Phone calendar.`,
      );
    }
    if (tooOften) {
      await nudge(row.user_id, (mine) =>
        mine
          ? `Your phone-calendar link is being checked far more often than a calendar app would. If you shared it, replace it in Calendar → Phone calendar.`
          : `${owner}'s phone-calendar link is being checked far more often than a calendar app would. It may have been shared; you can cancel it in Calendar → Phone calendar.`,
      );
    }
  }

  app.get("/cal/:file", async (c) => {
    // Never cached by anything in between, never shown in search engines, never passed on as a referrer.
    c.header("cache-control", "private, no-store");
    c.header("x-robots-tag", "noindex, nofollow");
    c.header("referrer-policy", "no-referrer");
    const address = (c.req.header("x-forwarded-for") ?? "").split(",")[0].trim() || "here";
    const at = Date.now();
    if (wrongFrom(address, at).length >= MAX_WRONG) return c.text("Too many wrong links. Try again later.", 429);
    const token = c.req.param("file").replace(/\.ics$/, "");
    const { rows } = TOKEN.test(token)
      ? await pool.query(`SELECT l.*, u.name FROM calendar_links l JOIN "user" u ON u.id = l.user_id WHERE l.token = $1`, [token])
      : { rows: [] as any[] };
    const row = rows[0];
    if (!row) {
      const gone = TOKEN.test(token) && (await pool.query(`SELECT 1 FROM calendar_links_gone WHERE token_hash = $1`, [hash(token)])).rowCount;
      // A cancelled link isn't someone guessing: its phone just hasn't been told yet.
      if (gone) return c.text("This calendar link was turned off. Ask the family for a new one in Family Buddy.", 410);
      wrongFrom(address, at).push(at);
      return c.text("No calendar here.", 404);
    }
    let events: SavedEvent[];
    try {
      events = (await botGet<{ events: SavedEvent[] }>(config, "/calendar/all")).events;
    } catch {
      c.header("retry-after", "300");
      return c.text("Family Buddy is busy. Try again in a few minutes.", 503);
    }
    await noteUse(row, appName(c.req.header("user-agent") ?? "")).catch(() => {});
    const family = (await pool.query(`SELECT value->>'name' AS name FROM settings WHERE key = 'family_name'`)).rows[0]?.name?.trim();
    const byHand = process.env.TZ?.trim();
    const tz = (await familyTimeZone(pool).catch(() => undefined)) ?? (isTimeZone(byHand) ? byHand : undefined);
    const body = buildCalendar(events, {
      name: family ? `${family} Family` : "Family",
      tz,
      ...(await shown()),
      now: now(),
    });
    c.header("content-type", "text/calendar; charset=utf-8");
    c.header("content-disposition", 'inline; filename="family.ics"');
    return c.body(body);
  });
}
