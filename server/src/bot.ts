// Talking to the Buddy bot through its private door (bot/web_door.py).
import type pg from "pg";
import type { Config } from "./config.js";

export class BotUnreachable extends Error {}

export async function askBot(config: Config, msg: { chatId: string; name: string; userId: string; text: string }) {
  let res: Response;
  try {
    res = await fetch(`${config.botUrl}/message`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
      body: JSON.stringify({ chat_id: msg.chatId, name: msg.name, user_id: msg.userId, text: msg.text }),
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
 * Collect reminders and routines the bot left for app chats, and add each to that
 * person's chat. Picks up from where it last stopped, and never adds one twice.
 */
export async function pollOutbox(pool: pg.Pool, config: Config) {
  const cursor = await pool.query(`SELECT last_id FROM outbox_cursor WHERE id = 1`);
  const after = cursor.rows[0]?.last_id ?? 0;
  const res = await fetch(`${config.botUrl}/outbox?after=${after}`, {
    headers: { "x-worker-secret": config.workerSecret },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new BotUnreachable(`bot answered ${res.status}`);
  const { items } = (await res.json()) as { items: { id: number; chat_id: string; text: string }[] };
  let last = after;
  for (const item of items) {
    last = Math.max(last, item.id);
    if (!item.chat_id.startsWith("app:")) continue;
    const userId = item.chat_id.slice(4);
    // Only for people who exist; a message for an unknown chat is skipped.
    await pool.query(
      `INSERT INTO messages (user_id, sender, text, outbox_id)
       SELECT $1, 'buddy', $2, $3 WHERE EXISTS (SELECT 1 FROM "user" WHERE id = $1)
       ON CONFLICT (outbox_id) DO NOTHING`,
      [userId, item.text, item.id],
    );
  }
  if (last !== after) {
    await pool.query(
      `INSERT INTO outbox_cursor (id, last_id) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET last_id = $1`,
      [last],
    );
  }
}
