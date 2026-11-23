// Talking to the Buddy bot through its private door (bot/web_door.py).
import type pg from "pg";
import type { Config } from "./config.js";
import { latestThread, ownThread } from "./threads.js";

export class BotUnreachable extends Error {}

export async function askBot(
  config: Config,
  msg: { chatId: string; name: string; userId: string; text: string; thread?: string | null; kid?: boolean },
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
export async function pollOutbox(pool: pg.Pool, config: Config) {
  const cursor = await pool.query(`SELECT last_id FROM outbox_cursor WHERE id = 1`);
  const after = cursor.rows[0]?.last_id ?? 0;
  const res = await fetch(`${config.botUrl}/outbox?after=${after}`, {
    headers: { "x-worker-secret": config.workerSecret },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new BotUnreachable(`bot answered ${res.status}`);
  const { items } = (await res.json()) as { items: { id: number; chat_id: string; text: string; ask?: string; choices?: string[] }[] };
  let last = after;
  for (const item of items) {
    last = Math.max(last, item.id);
    if (!item.chat_id.startsWith("app:")) continue;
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
    await pool.query(
      `INSERT INTO messages (user_id, thread_id, sender, text, outbox_id, ask_id, ask_choices, ask_state)
       VALUES ($1, $2, 'buddy', $3, $4, $5, $6, $7) ON CONFLICT (outbox_id) DO NOTHING`,
      [userId, thread.id, item.text, item.id, ...ask],
    );
  }
  if (last !== after) {
    await pool.query(
      `INSERT INTO outbox_cursor (id, last_id) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET last_id = $1`,
      [last],
    );
  }
}
