// Notifications on people's phones and computers ("web push").
//
// Each grown-up can turn notifications on for each of their devices (Me → Notifications). The
// browser hands us an address to send to; we keep it in push_devices. When Buddy has something
// for someone (a reply, a question, a reminder, a birthday…), notify() sends a short note there.
//
// Two keys prove the notes come from this family's server. They are made the first time they're
// needed and kept in the settings table, so nobody has to set anything up.
//
// What people get is up to them: they can turn each kind off, and set quiet hours (by default
// 10pm to 7am, on the clock of their own phone or computer, which the app tells us). During quiet hours a note waits until the morning, except
// replies to something they just asked and reminders they set for an exact time.
import type pg from "pg";
import webpush from "web-push";
import type { Config } from "./config.js";

/** The kinds of notification people can turn on and off. */
export const KINDS = ["chats", "reminders", "events", "papers", "lists"] as const;
export type Kind = (typeof KINDS)[number];

export type Prefs = Record<Kind, boolean> & {
  quiet: { from: string; to: string } | null;
  /** Their time zone, like "Asia/Kolkata", from their own device. Quiet hours follow it. */
  tz?: string;
};

export const DEFAULT_PREFS: Prefs = {
  chats: true,
  reminders: true,
  events: true,
  papers: true,
  lists: false,
  quiet: { from: "22:00", to: "07:00" },
};

/** What a device shows: a title, a line of text, and the screen to open when it's tapped. */
export type Note = {
  kind: Kind;
  title: string;
  body: string;
  /** The app's own address to open, like "/chat/12". */
  url: string;
  /** Notes with the same tag replace each other instead of piling up (one per chat, say). */
  tag?: string;
  /** Sent even in quiet hours: a reply to what they just asked, or a reminder at a time they chose. */
  urgent?: boolean;
};

export type Device = { endpoint: string; keys: { p256dh: string; auth: string } };

/** Sends one note to one device. Tests replace it; the real one uses web-push. */
export type PushSender = (device: Device, payload: string, keys: { publicKey: string; privateKey: string }, subject: string) => Promise<void>;

/** A device that has gone (the person turned notifications off in the browser, or uninstalled). */
export class DeviceGone extends Error {}

export const realSender: PushSender = async (device, payload, keys, subject) => {
  try {
    await webpush.sendNotification(device, payload, {
      vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
      TTL: 60 * 60 * 24,
    });
  } catch (problem) {
    const status = (problem as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) throw new DeviceGone();
    throw problem;
  }
};

export async function createPushTables(pool: pg.Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS push_devices (
      id          serial PRIMARY KEY,
      user_id     text NOT NULL,
      endpoint    text UNIQUE NOT NULL,
      p256dh      text NOT NULL,
      auth        text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS push_devices_by_user ON push_devices (user_id);
    -- What each person wants to be told about, and their quiet hours.
    CREATE TABLE IF NOT EXISTS notify_prefs (
      user_id  text PRIMARY KEY,
      prefs    jsonb NOT NULL
    );
    -- Notes held back during someone's quiet hours, sent when the quiet hours end.
    CREATE TABLE IF NOT EXISTS push_waiting (
      id       serial PRIMARY KEY,
      user_id  text NOT NULL,
      note     jsonb NOT NULL,
      send_at  timestamptz NOT NULL
    );
  `);
}

/** The server's two push keys, made the first time they're asked for. */
export async function pushKeys(pool: pg.Pool): Promise<{ publicKey: string; privateKey: string }> {
  const found = await pool.query(`SELECT value FROM settings WHERE key = 'push_keys'`);
  if (found.rows[0]) return found.rows[0].value;
  const made = webpush.generateVAPIDKeys();
  await pool.query(`INSERT INTO settings (key, value) VALUES ('push_keys', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(made)]);
  // If two requests raced, both use whichever was saved first.
  return (await pool.query(`SELECT value FROM settings WHERE key = 'push_keys'`)).rows[0].value;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A real time zone name, like "Asia/Kolkata"? */
export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64 || !/^[A-Za-z_+\-/0-9]+$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The day ("2026-11-28") and the hour and minute it is now in a time zone (the server's own if none). */
export function localParts(now: Date, tz?: string) {
  if (!tz) {
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    return { day, hour: now.getHours(), minute: now.getMinutes() };
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) };
}

/** Tidy what the app sent: unknown parts dropped, missing ones from the defaults. */
export function cleanPrefs(given: unknown): Prefs {
  const g = (given && typeof given === "object" ? given : {}) as Record<string, unknown>;
  const prefs = { ...DEFAULT_PREFS };
  for (const kind of KINDS) if (typeof g[kind] === "boolean") prefs[kind] = g[kind] as boolean;
  if (g.quiet === null) prefs.quiet = null;
  else if (g.quiet && typeof g.quiet === "object") {
    const q = g.quiet as Record<string, unknown>;
    if (typeof q.from === "string" && typeof q.to === "string" && TIME.test(q.from) && TIME.test(q.to) && q.from !== q.to) {
      prefs.quiet = { from: q.from, to: q.to };
    }
  }
  if (isTimeZone(g.tz)) prefs.tz = g.tz;
  return prefs;
}

export async function prefsOf(pool: pg.Pool, userId: string): Promise<Prefs> {
  const { rows } = await pool.query(`SELECT prefs FROM notify_prefs WHERE user_id = $1`, [userId]);
  return cleanPrefs(rows[0]?.prefs);
}

export async function savePrefs(pool: pg.Pool, userId: string, given: unknown): Promise<Prefs> {
  // The time zone comes from the device, not the screen: keep the saved one unless a new one is given.
  const before = await prefsOf(pool, userId);
  const prefs = cleanPrefs({ tz: before.tz, ...(given as object) });
  await pool.query(
    `INSERT INTO notify_prefs (user_id, prefs) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET prefs = $2`,
    [userId, JSON.stringify(prefs)],
  );
  return prefs;
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** If `now` is inside the quiet hours (on the clock of time zone `tz`), when they end; otherwise null. */
export function quietUntil(quiet: Prefs["quiet"], now: Date, tz?: string): Date | null {
  if (!quiet) return null;
  const from = minutes(quiet.from);
  const to = minutes(quiet.to);
  const local = localParts(now, tz);
  const at = local.hour * 60 + local.minute;
  // 22:00 to 07:00 wraps past midnight; 13:00 to 15:00 doesn't.
  const inside = from < to ? at >= from && at < to : at >= from || at < to;
  if (!inside) return null;
  const minutesLeft = (to - at + 1440) % 1440;
  const end = new Date(now.getTime() + minutesLeft * 60_000);
  end.setSeconds(0, 0);
  return end;
}

export type Notifier = {
  /** Tell one person, if they want this kind of note (held back during their quiet hours). */
  notify: (userId: string, note: Note) => Promise<void>;
  /** Send the notes whose quiet hours have ended. */
  sendWaiting: () => Promise<void>;
};

export function makeNotifier(pool: pg.Pool, config: Config, send: PushSender = realSender, now = () => new Date()): Notifier {
  // Apple and the browsers want a way to reach whoever runs the server: its https address will do.
  const subject = config.publicUrl.startsWith("https://") ? config.publicUrl : "mailto:buddy@family.invalid";

  async function deliver(userId: string, note: Note) {
    const { rows } = await pool.query(`SELECT * FROM push_devices WHERE user_id = $1`, [userId]);
    if (!rows.length) return;
    const keys = await pushKeys(pool);
    const payload = JSON.stringify({ title: note.title, body: note.body, url: note.url, tag: note.tag ?? note.kind });
    for (const row of rows) {
      try {
        await send({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, payload, keys, subject);
      } catch (problem) {
        if (problem instanceof DeviceGone) await pool.query(`DELETE FROM push_devices WHERE id = $1`, [row.id]);
        // Anything else (the push service is down): this note is lost, the next one may get through.
      }
    }
  }

  return {
    async notify(userId, note) {
      // Kids on the family iPad don't get notifications.
      if (userId.startsWith("kid:")) return;
      const prefs = await prefsOf(pool, userId);
      if (!prefs[note.kind]) return;
      const until = note.urgent ? null : quietUntil(prefs.quiet, now(), prefs.tz);
      if (until) {
        await pool.query(`INSERT INTO push_waiting (user_id, note, send_at) VALUES ($1, $2, $3)`, [userId, JSON.stringify(note), until]);
        return;
      }
      await deliver(userId, note);
    },
    async sendWaiting() {
      const { rows } = await pool.query(`DELETE FROM push_waiting WHERE send_at <= $1 RETURNING *`, [now()]);
      for (const row of rows) await deliver(row.user_id, row.note);
    },
  };
}

/** Keep the body short: notifications show a line or two. */
export function shorten(text: string, most = 140) {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > most ? flat.slice(0, most - 1).trimEnd() + "…" : flat || "Sent you something.";
}

/**
 * The family's own time zone: the admin's device's (or else anyone's), unless whoever runs the
 * server set TZ to something other than UTC by hand. Undefined means "use the server's clock".
 */
export async function familyTimeZone(pool: pg.Pool): Promise<string | undefined> {
  const byHand = process.env.TZ?.trim();
  if (byHand && !["UTC", "Etc/UTC", "GMT"].includes(byHand)) return undefined;
  const { rows } = await pool.query(
    `SELECT p.prefs->>'tz' AS tz FROM notify_prefs p JOIN "user" u ON u.id = p.user_id
      WHERE p.prefs ? 'tz' ORDER BY (u.role = 'admin') DESC, u."createdAt" LIMIT 1`,
  );
  return isTimeZone(rows[0]?.tz) ? rows[0].tz : undefined;
}
