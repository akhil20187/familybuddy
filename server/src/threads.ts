// Each person's separate chats with Buddy ("threads"). Buddy is handed only the thread's own
// history, so a new chat starts fresh. Reminders and routines Buddy sends by itself go into the
// thread the person used most recently (see pollOutbox in bot.ts).
import type pg from "pg";

export type Thread = { id: number; user_id: string; title: string | null; created_at: Date; legacy: boolean };

/** When a thread was last active: its newest message, or when it was made if that is later. */
const ACTIVE_AT = `GREATEST(t.created_at, COALESCE((SELECT max(m.created_at) FROM messages m WHERE m.thread_id = t.id), t.created_at))`;

/** One of this person's threads, or null if it isn't theirs (or doesn't exist). */
export async function ownThread(pool: pg.Pool, userId: string, id: unknown): Promise<Thread | null> {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0 || n > 2_147_483_647) return null;
  const { rows } = await pool.query(`SELECT * FROM threads WHERE id = $1 AND user_id = $2`, [n, userId]);
  return rows[0] ?? null;
}

/** The thread this person used most recently. Makes a first one if they have none and `make` is set. */
export async function latestThread(pool: pg.Pool, userId: string, make = true): Promise<Thread | null> {
  const { rows } = await pool.query(
    `SELECT t.* FROM threads t WHERE t.user_id = $1 ORDER BY ${ACTIVE_AT} DESC, t.id DESC LIMIT 1`,
    [userId],
  );
  if (rows[0] || !make) return rows[0] ?? null;
  return (await pool.query(`INSERT INTO threads (user_id) VALUES ($1) RETURNING *`, [userId])).rows[0];
}

/** A new, empty thread. If there is already an empty one, that is used, so tapping "New chat" twice doesn't pile them up. */
export async function newThread(pool: pg.Pool, userId: string): Promise<Thread> {
  const empty = await pool.query(
    `SELECT * FROM threads t WHERE t.user_id = $1 AND NOT t.legacy
       AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.thread_id = t.id)
     ORDER BY t.id DESC LIMIT 1`,
    [userId],
  );
  if (empty.rows[0]) {
    // Brought to the top of the list, as if just made.
    return (await pool.query(`UPDATE threads SET created_at = now() WHERE id = $1 RETURNING *`, [empty.rows[0].id])).rows[0];
  }
  return (await pool.query(`INSERT INTO threads (user_id) VALUES ($1) RETURNING *`, [userId])).rows[0];
}

/** Every thread of this person, most recently active first, with its newest message. */
export async function listThreads(pool: pg.Pool, userId: string) {
  const { rows } = await pool.query(
    `SELECT t.id, t.title, t.created_at, ${ACTIVE_AT} AS active_at, last.sender, last.text, last.created_at AS last_at
     FROM threads t
     LEFT JOIN LATERAL (
       SELECT m.sender, m.created_at,
         -- A message that is only a file shows as "📎 its name" in the chat list.
         CASE WHEN m.text = '' AND coalesce(f.filename, p.title) IS NOT NULL THEN '📎 ' || coalesce(f.filename, p.title) ELSE m.text END AS text
       FROM messages m LEFT JOIN chat_files f ON f.message_id = m.id LEFT JOIN papers p ON p.id = m.paper_id
       WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) last ON true
     WHERE t.user_id = $1
     ORDER BY active_at DESC, t.id DESC`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title as string | null,
    createdAt: r.created_at,
    activeAt: r.active_at,
    last: r.text == null ? null : { sender: r.sender as "me" | "buddy", text: r.text as string, createdAt: r.last_at },
  }));
}

/** A thread with no title is named after the first thing said in it. */
export async function nameThreadIfNew(pool: pg.Pool, thread: Thread, firstWords: string) {
  if (thread.title) return;
  const line = firstWords.split("\n")[0].trim();
  const title = line.length > 40 ? line.slice(0, 39).trimEnd() + "…" : line;
  await pool.query(`UPDATE threads SET title = $2 WHERE id = $1 AND title IS NULL`, [thread.id, title]);
}

/** What Buddy is told about which thread this is. The first (legacy) thread uses Buddy's old history, so it has none. */
export const botThread = (thread: Thread) => (thread.legacy ? null : String(thread.id));
