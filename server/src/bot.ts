// Talking to the Buddy bot through its private door (bot/web_door.py).
import type pg from "pg";
import type { Config } from "./config.js";
import { buddyCanForget, fetchFromBuddy, NO_PAPERS_FOR_KIDS, NOT_DELIVERED, PAPER_GONE } from "./chatFiles.js";
import { shorten, type Kind, type Note, type Notifier } from "./push.js";
import { latestThread, ownThread } from "./threads.js";

export class BotUnreachable extends Error {}

export async function askBot(
  config: Config,
  msg: {
    chatId: string; name: string; userId: string; text: string; thread?: string | null; kid?: boolean;
    /** A file the person uploaded: its bytes only when Buddy can read it (see app.ts). */
    file?: { name: string; mime: string; data?: string };
  },
) {
  let res: Response;
  try {
    res = await fetch(`${config.botUrl}/message`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
      // "thread" is left out for the first chat, which uses Buddy's old history.
      body: JSON.stringify({
        chat_id: msg.chatId, name: msg.name, user_id: msg.userId, text: msg.text,
        ...(msg.thread ? { thread: msg.thread } : {}),
        // A kid on the family iPad: Buddy keeps it simple and keeps grown-up things to itself.
        ...(msg.kid ? { kid: true } : {}),
        ...(msg.file ? { file: msg.file } : {}),
      }),
      signal: AbortSignal.timeout(config.botTimeoutMs),
    });
  } catch (problem) {
    throw new BotUnreachable(String(problem));
  }
  if (!res.ok) throw new BotUnreachable(`bot answered ${res.status}`);
  const body = (await res.json()) as { reply?: string; outbox_id?: number | null };
  // The bot also leaves the reply in its outbox under this number, so a reply is never added twice.
  return { reply: body.reply ?? "", outboxId: body.outbox_id ?? null };
}

/** Ask Buddy's door for something (lists, notes). */
export async function botGet<T = unknown>(config: Config, path: string): Promise<T> {
  const res = await fetch(`${config.botUrl}${path}`, {
    headers: { "x-worker-secret": config.workerSecret },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new BotUnreachable(`bot answered ${res.status}`);
  return (await res.json()) as T;
}

/** Tell Buddy's door to change something (a list). */
export async function botPost(config: Config, path: string, body: unknown) {
  const res = await fetch(`${config.botUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new BotUnreachable(`bot answered ${res.status}`);
  return res.json();
}

/**
 * Collect reminders, routines and late replies the bot left for app chats, and add each to that
 * person's chats. Picks up from where it last stopped, and never adds one twice.
 *
 * A late reply names its thread ("app:<user>#<thread>") and goes back there. Anything else
 * (reminders, routines, class alerts) goes into the chat the person used most recently.
 */
export function pollOutbox(pool: pg.Pool, config: Config, notifier?: Notifier): Promise<void> {
  // One collection at a time: the timer and a chat turn can both ask for one at once.
  const run = outboxQueue.then(() => collectOutbox(pool, config, notifier));
  outboxQueue = run.catch(() => {});
  return run;
}
let outboxQueue: Promise<void> = Promise.resolve();

/** Resolves once any collection already under way has finished (an erase or import waits for this). */
export function outboxIdle(): Promise<void> {
  return outboxQueue;
}

async function collectOutbox(pool: pg.Pool, config: Config, notifier?: Notifier) {
  const cursor = await pool.query(`SELECT last_id FROM outbox_cursor WHERE id = 1`);
  const after = cursor.rows[0]?.last_id ?? 0;
  const res = await fetch(`${config.botUrl}/outbox?after=${after}`, {
    headers: { "x-worker-secret": config.workerSecret },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new BotUnreachable(`bot answered ${res.status}`);
  const { items } = (await res.json()) as {
    items: OutboxItem[];
  };
  let last = after;
  for (const item of items) {
    last = Math.max(last, item.id);
    if (!item.chat_id.startsWith("app:")) continue;
    // For several people at once (the whole family, or the people who share a list): one copy each.
    const group = groupOf(item.chat_id);
    if (group) {
      // A list note is only a notification: it doesn't go into anyone's chat.
      const chatToo = item.kind !== "list";
      for (const userId of await grownUps(pool, group)) {
        if (userId === group.leaveOut) continue;
        const thread = chatToo ? (await latestThread(pool, userId))! : null;
        const db = await pool.connect();
        let saved = false;
        try {
          await db.query("BEGIN");
          const first = await db.query(
            `INSERT INTO group_deliveries (outbox_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1`,
            [item.id, userId],
          );
          if (first.rows[0]) {
            if (thread) await db.query(`INSERT INTO messages (user_id, thread_id, sender, text) VALUES ($1, $2, 'buddy', $3)`, [userId, thread.id, item.text]);
            saved = true;
          }
          await db.query("COMMIT");
        } catch (problem) {
          await db.query("ROLLBACK");
          throw problem;
        } finally {
          db.release();
        }
        if (saved && notifier) await notifier.notify(userId, noteFor(item, thread?.id ?? null, false)).catch(() => {});
      }
      continue;
    }
    const [userId, threadName] = item.chat_id.slice(4).split("#");
    // Only for people who exist; a message for an unknown chat is skipped.
    // (A kid has no account, but has chats.)
    const known = await pool.query(
      `SELECT 1 FROM "user" WHERE id = $1 UNION ALL SELECT 1 FROM threads WHERE user_id = $1 LIMIT 1`,
      [userId],
    );
    if (!known.rows[0]) continue;
    const already = await pool.query(`SELECT 1 FROM messages WHERE outbox_id = $1`, [item.id]);
    if (already.rows[0]) continue;
    const thread =
      (threadName ? await ownThread(pool, userId, threadName) : null) ?? (await latestThread(pool, userId))!;
    // A question with buttons keeps Buddy's number for it and which buttons it offers.
    const ask = item.ask ? [item.ask, (item.choices ?? ["yes", "no"]).join(","), "open"] : [null, null, null];
    let text = item.text;
    let paperId: number | null = null;
    let file: { name: string; bytes: Uint8Array; mime: string } | null = null;
    if (item.file) {
      // Buddy's file: fetched and checked again here; if it's gone or not allowed, say so plainly.
      const got = await fetchFromBuddy(config, item.id, item.file.name);
      if (got) file = { name: item.file.name, ...got };
      else text = NOT_DELIVERED;
    } else if (item.paper != null) {
      // A Family paper: never in a kid's chat, whatever Buddy asked. Linked, not copied.
      if (userId.startsWith("kid:")) text = NO_PAPERS_FOR_KIDS;
      else {
        const paper = await pool.query(`SELECT 1 FROM papers WHERE id = $1`, [item.paper]);
        if (paper.rows[0]) paperId = item.paper;
        else text = PAPER_GONE;
      }
    }
    const db = await pool.connect();
    let delivered = false;
    try {
      await db.query("BEGIN");
      const saved = await db.query(
        `INSERT INTO messages (user_id, thread_id, sender, text, outbox_id, ask_id, ask_choices, ask_state, paper_id)
         VALUES ($1, $2, 'buddy', $3, $4, $5, $6, $7, $8) ON CONFLICT (outbox_id) DO NOTHING RETURNING id`,
        [userId, thread.id, text, item.id, ...ask, paperId],
      );
      if (file && saved.rows[0]) {
        await db.query(`INSERT INTO chat_files (message_id, filename, mime, size, data) VALUES ($1, $2, $3, $4, $5)`, [
          saved.rows[0].id, file.name, file.mime, file.bytes.length, Buffer.from(file.bytes),
        ]);
      }
      await db.query("COMMIT");
      delivered = Boolean(saved.rows[0]);
    } catch (problem) {
      await db.query("ROLLBACK");
      throw problem;
    } finally {
      db.release();
    }
    if (delivered && notifier) await notifier.notify(userId, noteFor(item, thread.id, Boolean(threadName))).catch(() => {});
    // Saved, or refused for good: either way Buddy can delete its copy.
    if (item.file) await buddyCanForget(config, item.id);
  }
  if (last !== after) {
    await pool.query(
      `INSERT INTO outbox_cursor (id, last_id) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET last_id = $1`,
      [last],
    );
  }
}

type OutboxItem = {
  id: number; chat_id: string; text: string; ask?: string; choices?: string[]; file?: { name: string }; paper?: number;
  /** What it is, so the right people are told the right way (see noteFor). Older Buddies leave it out. */
  kind?: string;
  /** The app screen its notification opens, like "/lists/groceries" (otherwise the chat). */
  screen?: string;
};

type Group = { family: true } | { ids: string[] } | { names: string[] };

/**
 * "app:*family" is every grown-up; "app:*to:<id>,<id>" is just those people (the ones a list is
 * shared with); "app:*names:<name>,<name>" is family members by first name (a calendar event's
 * "who"). Anything else is one person's chat.
 */
function groupOf(address: string): (Group & { leaveOut?: string }) | null {
  // "…!<id>" leaves that person out (whoever added to a list doesn't need telling).
  const [chatId, leaveOut] = address.split("!");
  const group = groupOnly(chatId);
  return group && leaveOut ? { ...group, leaveOut } : group;
}

function groupOnly(chatId: string): Group | null {
  if (chatId === "app:*family") return { family: true };
  const after = (prefix: string) => chatId.slice(prefix.length).split(",").map((v) => v.trim()).filter(Boolean);
  if (chatId.startsWith("app:*to:")) return { ids: after("app:*to:") };
  if (chatId.startsWith("app:*names:")) return { names: after("app:*names:") };
  return null;
}

/**
 * The grown-ups in a group who have accounts (kids never get these). Names are matched to
 * grown-ups by first or full name; if any name isn't a grown-up (a kid's event, say), the
 * whole family is told.
 */
async function grownUps(pool: pg.Pool, group: Group): Promise<string[]> {
  const { rows } = await pool.query(`SELECT id, name FROM "user" ORDER BY "createdAt"`);
  if ("ids" in group) return rows.filter((r) => group.ids.includes(r.id)).map((r) => r.id);
  if ("names" in group) {
    const norm = (v: string) => v.trim().toLowerCase();
    const matches = (name: string) =>
      rows.filter((r) => norm(r.name) === norm(name) || norm(String(r.name).split(/\s+/)[0]) === norm(name));
    const found = group.names.map(matches);
    if (found.length && found.every((m) => m.length)) return [...new Set(found.flat().map((r) => r.id))];
  }
  return rows.map((r) => r.id);
}

/** Which kind of note each of Buddy's messages makes (people turn kinds on and off in Me). */
const KIND_OF: Record<string, Kind> = {
  reply: "chats", question: "chats",
  reminder: "reminders", routine: "reminders", summary: "reminders",
  event: "events", birthday: "events", soon: "events", class: "events",
  paper: "papers", list: "lists",
};
const TITLE_OF: Record<string, string> = {
  reply: "Buddy", question: "Buddy has a question", reminder: "Reminder", routine: "Buddy",
  summary: "Today's list", event: "Coming up", birthday: "Coming up", soon: "Starting soon", class: "Class starting",
  paper: "Family papers", list: "Lists",
};

export function noteFor(item: OutboxItem, threadId: number | null, isReply: boolean): Note {
  const kind = item.kind && KIND_OF[item.kind] ? item.kind : item.ask ? "question" : isReply ? "reply" : "reminder";
  const body = item.text ? shorten(item.text) : item.file ? `📎 ${item.file.name}` : item.paper != null ? "📎 A family paper" : "Sent you something.";
  return {
    kind: KIND_OF[kind],
    title: TITLE_OF[kind],
    body,
    // Only the app's own screens: a path like /lists/repairs, never another website.
    url: item.screen && /^\/[a-z0-9/%_\- ]*$/i.test(item.screen) && !item.screen.startsWith("//") ? item.screen : threadId ? `/chat/${threadId}` : "/",
    // Replies in one chat replace each other; reminders and alerts each stay.
    tag: kind === "reply" || kind === "question" ? `chat-${threadId}` : `buddy-${item.id}`,
    // Replies to what someone just asked, reminders at a time they chose, and something about to
    // start (an event in an hour, a class in 10 minutes) come even in quiet hours.
    urgent: ["reply", "question", "reminder", "soon", "class"].includes(kind),
  };
}

/**
 * Hand Buddy the family's grown-ups (id, name, role), so it can share a list "with Priya".
 * Sent again only when someone joins or a name changes.
 */
export async function syncAccounts(pool: pg.Pool, config: Config, last: { sent: string }) {
  const { rows } = await pool.query(`SELECT id, name, role FROM "user" ORDER BY "createdAt"`);
  // The role too: only the admin may decide who sees an old list nobody owns.
  const body = JSON.stringify({ accounts: rows.map((r) => ({ id: r.id, name: r.name, role: r.role })) });
  if (body === last.sent) return;
  const res = await fetch(`${config.botUrl}/accounts`, {
    method: "PUT",
    headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) last.sent = body;
}

/**
 * Tell Buddy the family's time zone (see familyTimeZone in push.ts), so birthdays, the morning list
 * and reminders go by the family's clock. Sent again only when it changes.
 */
export async function syncClock(config: Config, tz: string | undefined, last: { sent: string }) {
  if (!tz || tz === last.sent) return;
  const res = await fetch(`${config.botUrl}/clock`, {
    method: "PUT",
    headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
    body: JSON.stringify({ tz }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) last.sent = tz;
}
