// The family calendar on people's phones: each grown-up gets their own private link to it
// (an .ics "subscribed calendar" that iPhone, Google Calendar and Outlook all read).
//
// Google and Outlook can't send a password with a subscribed calendar, so the link is the key:
// - one link per person, so one can be cancelled without breaking everyone else's;
// - 32 random bytes, which can't be guessed. Wrong links are slowed down per address and overall,
//   but a real link is always answered, so nobody can block the family's calendar by guessing;
// - the links phones get use https (webcals:// for Apple), so the link isn't sent in the clear;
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
import { buildCalendar } from "./ics.js";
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
/** Wrong links from one address in 15 minutes before its wrong tries are turned away. */
const MAX_WRONG = 20;
/** And from everyone together (guessers can claim to be anywhere). */
const MAX_WRONG_OVERALL = 200;
const WRONG_WINDOW_MS = 15 * 60 * 1000;
/** Addresses remembered at once, so made-up addresses can't fill the server's memory. */
const MAX_ADDRESSES = 5_000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Which calendar app is asking, from what it says about itself. */
export function appName(userAgent: string): string {
  // Apple's calendar fetchers name themselves; a browser on an iPhone or Mac is still a browser.
  if (/dataaccessd|calendaragent|coredav|accountsd/i.test(userAgent)) return "Apple Calendar";
  if (/mozilla/i.test(userAgent)) return "a web browser";
  if (/microsoft|outlook|exchange/i.test(userAgent)) return "Outlook";
  if (/google/i.test(userAgent)) return "Google Calendar";
  if (/iphone|ipad|ios|mac ?os|darwin|cfnetwork/i.test(userAgent)) return "Apple Calendar";
  return "another calendar app";
}

/** The calendar's name on phones: "Sharma" becomes "Sharma Family"; "The Sharma Family" stays as it is. */
export function calendarName(familyName: string | undefined): string {
  const name = (familyName ?? "").trim();
  if (!name) return "Family";
  return /\bfamily$/i.test(name) ? name : `${name} Family`;
}

/** Whether phones' calendar apps (Google's and Microsoft's servers, too) can reach this address. */
export function reachableFromInternet(publicUrl: string): boolean {
  let host: string;
  try {
    host = new URL(publicUrl).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (host === "localhost" || host === "0.0.0.0" || host === "::1" || !host.includes(".") && !host.includes(":")) return false;
  if (/\.(local|lan|home|internal|localdomain|home\.arpa)$/.test(host)) return false;
  // Home and office network addresses: 10.x, 127.x, 169.254.x, 172.16–31.x, 192.168.x, 100.64–127.x (Tailscale and the like).
  const ip = host.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])];
    if (a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return false;
  }
  if (/^(fc|fd|fe80)/.test(host)) return false;
  return true;
}

/** The time zone the calendar uses: the admin's device, else TZ when it was set to a real zone (not UTC). */
export async function calendarTimeZone(pool: pg.Pool): Promise<string | undefined> {
  const fromDevice = await familyTimeZone(pool).catch(() => undefined);
  if (fromDevice) return fromDevice;
  const byHand = process.env.TZ?.trim();
  return isTimeZone(byHand) && !["UTC", "Etc/UTC", "GMT", "Etc/GMT", "UCT", "Zulu"].includes(byHand) ? byHand : undefined;
}

export function calendarLinkRoutes(
  app: Hono,
  deps: { pool: pg.Pool; config: Config; whoIs: (c: Context) => Promise<Me | null>; notifier: Notifier; now: () => Date },
) {
  const { pool, config, whoIs, notifier, now } = deps;
  const needSignIn = (c: Context) => c.json({ error: "Please sign in." }, 401);
  const feedUrl = (token: string) => `${config.publicUrl.replace(/\/$/, "")}/cal/${token}.ics`;
  // Phones can only reach the link if the server is on the internet.
  const reachable = reachableFromInternet(config.publicUrl);

  const linkInfo = (row: any) => {
    const url = feedUrl(row.token);
    // webcals:// is Apple's "subscribe" over https; plain webcal:// would send the link unencrypted first.
    const webcal = url.startsWith("https://") ? url.replace(/^https:\/\//, "webcals://") : url.replace(/^http:\/\//, "webcal://");
    return {
      url,
      webcal,
      google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(url)}`,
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
    const row = await oneAtATime(me.id, async (db) => {
      await retire(db, me.id);
      const { rows } = await db.query(`INSERT INTO calendar_links (user_id, token) VALUES ($1, $2) RETURNING *`, [me.id, token]);
      return rows[0];
    });
    return c.json({ link: linkInfo(row), reachable, ...(await shown()) }, 201);
  });

  /**
   * Changes to one person's link, one at a time (two taps on "Replace" at once wait for each
   * other instead of failing), all or nothing.
   */
  async function oneAtATime<T>(userId: string, work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query(`SELECT pg_advisory_xact_lock(hashtext('calendar_link:' || $1))`, [userId]);
      const result = await work(db);
      await db.query("COMMIT");
      return result;
    } catch (e) {
      await db.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      db.release();
    }
  }

  /** Take someone's link away; phones still asking for it are told it's gone. Returns whether there was one. */
  async function retire(db: pg.PoolClient, userId: string) {
    const { rows } = await db.query(`DELETE FROM calendar_links WHERE user_id = $1 RETURNING token`, [userId]);
    if (rows[0]) await db.query(`INSERT INTO calendar_links_gone (token_hash) VALUES ($1) ON CONFLICT DO NOTHING`, [hash(rows[0].token)]);
    // Phones stop asking for an old link after a while; forget ones gone over a year.
    await db.query(`DELETE FROM calendar_links_gone WHERE gone_at < now() - interval '400 days'`);
    return rows.length > 0;
  }

  const cancel = (userId: string) => oneAtATime(userId, (db) => retire(db, userId));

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
    const pick = (v: unknown) => (typeof v === "boolean" ? v : null);
    // Only what was sent changes (one switch at a time), in one step, so two quick taps can't undo each other.
    const was = (key: string) => `(coalesce((settings.value->>'${key}')::boolean, false) OR coalesce((settings.value->>'details')::boolean, false))`;
    const { rows } = await pool.query(
      `INSERT INTO settings (key, value)
         VALUES ('calendar_feed', jsonb_build_object('places', coalesce($1::boolean, false), 'notes', coalesce($2::boolean, false)))
       ON CONFLICT (key) DO UPDATE SET value = jsonb_build_object(
         'places', CASE WHEN $1::boolean IS NULL THEN ${was("places")} ELSE $1::boolean END,
         'notes', CASE WHEN $2::boolean IS NULL THEN ${was("notes")} ELSE $2::boolean END)
       RETURNING value`,
      [pick(b?.places), pick(b?.notes)],
    );
    return c.json({ places: rows[0].value.places === true, notes: rows[0].value.notes === true });
  });

  // ---- The calendar itself, as phones fetch it ----
  // Wrong links seen lately, per address and for everyone. Only wrong links are counted or
  // turned away: a real link is always answered, so guessing can't block the family's calendar.
  const wrong = new Map<string, number[]>();
  let wrongOverall: number[] = [];
  /** Whether a wrong link from this address should be turned away; counts it either way. */
  const tooManyWrong = (address: string, at: number) => {
    const fresh = (list: number[]) => list.filter((t) => at - t < WRONG_WINDOW_MS);
    wrongOverall = fresh(wrongOverall);
    const mine = fresh(wrong.get(address) ?? []);
    const refused = mine.length >= MAX_WRONG || wrongOverall.length >= MAX_WRONG_OVERALL;
    mine.push(at);
    wrongOverall.push(at);
    wrong.delete(address); // re-added at the end: the Map keeps addresses oldest-first
    wrong.set(address, mine);
    for (const [key, list] of wrong) {
      if (wrong.size <= MAX_ADDRESSES && fresh(list).length) break;
      wrong.delete(key);
    }
    return refused;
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

  async function noteUse(userId: string, owner: string, appUsed: string) {
    const at = now();
    // Read and counted in one go, so checks arriving together are all counted.
    const counted = await oneAtATime(userId, async (db) => {
      const { rows } = await db.query(`SELECT apps, hour_start, hour_count, warned_at FROM calendar_links WHERE user_id = $1`, [userId]);
      const row = rows[0];
      if (!row) return null;
      const newHour = !row.hour_start || at.getTime() - new Date(row.hour_start).getTime() >= 3_600_000;
      const count = newHour ? 1 : row.hour_count + 1;
      const newApp = row.apps.length > 0 && !row.apps.includes(appUsed);
      const tooOften = count > BUSY_PER_HOUR && (!row.warned_at || at.getTime() - new Date(row.warned_at).getTime() > 86_400_000);
      await db.query(
        `UPDATE calendar_links SET last_used_at = $2, last_app = $3,
           apps = CASE WHEN $3 = ANY(apps) THEN apps ELSE array_append(apps, $3) END,
           hour_start = $4, hour_count = $5, warned_at = CASE WHEN $6 THEN $2 ELSE warned_at END
         WHERE user_id = $1`,
        [userId, at, appUsed, newHour ? at : row.hour_start, count, tooOften],
      );
      return { newApp, tooOften };
    });
    if (!counted) return;
    const { newApp, tooOften } = counted;
    if (newApp) {
      await nudge(userId, (mine) =>
        mine
          ? `Your phone-calendar link was just used by ${appUsed} for the first time. If that wasn't you, replace the link in Calendar → Phone calendar.`
          : `${owner}'s phone-calendar link was just used by ${appUsed} for the first time. If that wasn't ${owner}, turn the link off in Calendar → Phone calendar.`,
      );
    }
    if (tooOften) {
      await nudge(userId, (mine) =>
        mine
          ? `Your phone-calendar link is being checked far more often than a calendar app would. If you shared it, replace it in Calendar → Phone calendar.`
          : `${owner}'s phone-calendar link is being checked far more often than a calendar app would. It may have been shared; you can turn it off in Calendar → Phone calendar.`,
      );
    }
  }

  app.get("/cal/:file", async (c) => {
    // Never cached by anything in between, never shown in search engines, never passed on as a referrer.
    c.header("cache-control", "private, no-store");
    c.header("x-robots-tag", "noindex, nofollow");
    c.header("referrer-policy", "no-referrer");
    c.header("x-content-type-options", "nosniff");
    const token = c.req.param("file").replace(/\.ics$/, "");
    const real = TOKEN.test(token);
    const { rows } = real
      ? await pool.query(`SELECT l.user_id, u.name FROM calendar_links l JOIN "user" u ON u.id = l.user_id WHERE l.token = $1`, [token])
      : { rows: [] as any[] };
    const row = rows[0];
    if (!row) {
      const gone = real && (await pool.query(`SELECT 1 FROM calendar_links_gone WHERE token_hash = $1`, [hash(token)])).rowCount;
      // A cancelled link isn't someone guessing: its phone just hasn't been told yet.
      if (gone) return c.text("This calendar link was turned off. Ask the family for a new one in Family Buddy.", 410);
      // The nearest proxy (Railway's) adds the real address last; earlier ones can be made up.
      const address = (c.req.header("x-forwarded-for") ?? "").split(",").pop()!.trim() || "unknown";
      if (tooManyWrong(address, now().getTime())) return c.text("Too many wrong links. Try again later.", 429);
      return c.text("No calendar here.", 404);
    }
    let events: unknown[];
    try {
      events = (await botGet<{ events: unknown[] }>(config, "/calendar/all")).events;
    } catch {
      c.header("retry-after", "300");
      return c.text("Family Buddy is busy. Try again in a few minutes.", 503);
    }
    const family = (await pool.query(`SELECT value->>'name' AS name FROM settings WHERE key = 'family_name'`)).rows[0]?.name;
    const body = buildCalendar(events, {
      name: calendarName(family),
      tz: await calendarTimeZone(pool),
      ...(await shown()),
      now: now(),
    });
    // Counted once the calendar is ready to go (a failed check isn't a use).
    await noteUse(row.user_id, row.name, appName(c.req.header("user-agent") ?? "")).catch(() => {});
    c.header("content-type", "text/calendar; charset=utf-8");
    c.header("content-disposition", 'inline; filename="family.ics"');
    return c.body(body);
  });
}
