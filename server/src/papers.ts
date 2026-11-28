// Buddy's list of Family papers: titles only, never the files (see bot/papers_list.py).
// Handed over whenever a paper is added, changed or removed, and again if Buddy restarted.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { Config } from "./config.js";

export async function bumpPapersVersion(pool: pg.Pool) {
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ('papers_version', $1) ON CONFLICT (key) DO UPDATE SET value = $1`,
    [JSON.stringify(randomUUID())],
  );
}

export async function pushPapers(pool: pg.Pool, config: Config) {
  const [{ rows }, version] = await Promise.all([
    pool.query(`SELECT id, title, person, to_char(expires, 'YYYY-MM-DD') AS expires FROM papers ORDER BY id`),
    pool.query(`SELECT value FROM settings WHERE key = 'papers_version'`),
  ]);
  const res = await fetch(`${config.botUrl}/papers`, {
    method: "PUT",
    headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
    body: JSON.stringify({
      version: version.rows[0]?.value ?? "none",
      papers: rows.map((r) => ({ id: r.id, title: r.title, person: r.person, expires: r.expires })),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`bot answered ${res.status}`);
}

/** A paper changed: note it, and tell Buddy now (or on the next poll, if Buddy isn't running). */
export async function papersChanged(pool: pg.Pool, config: Config) {
  await bumpPapersVersion(pool);
  await pushPapers(pool, config).catch(() => {});
}

export async function syncPapers(pool: pg.Pool, config: Config) {
  let saved = (await pool.query(`SELECT value FROM settings WHERE key = 'papers_version'`)).rows[0]?.value;
  if (!saved) {
    // Papers saved before Buddy knew about papers: give the list a version so it is handed over.
    await bumpPapersVersion(pool);
    saved = (await pool.query(`SELECT value FROM settings WHERE key = 'papers_version'`)).rows[0]?.value;
  }
  const res = await fetch(`${config.botUrl}/health`, { signal: AbortSignal.timeout(5_000) });
  const health = (await res.json()) as { papers_version?: string | null };
  if (health.papers_version !== saved) await pushPapers(pool, config);
}

/** How many days before a paper runs out the family is told. */
export const PAPER_WARNINGS = [30, 7];
const ALERT_HOUR = 8;

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Once a day, from 8am on the server's clock: a paper that runs out in 30 or 7 days gets a message
 * in every grown-up's chat, and a notification ("Family papers" in Me → Notifications).
 * Returns the messages it added. Each warning is given once (remembered in settings).
 */
export async function warnAboutPapers(
  pool: pg.Pool,
  tell: (userId: string, text: string, key: string) => Promise<void>,
  now = new Date(),
) {
  if (now.getHours() < ALERT_HOUR) return 0;
  const today = localDay(now);
  const done = (await pool.query(`SELECT value FROM settings WHERE key = 'paper_warnings'`)).rows[0]?.value as string[] | undefined;
  const given = new Set(done ?? []);
  const { rows } = await pool.query(
    `SELECT id, title, person, to_char(expires, 'YYYY-MM-DD') AS expires, (expires - $1::date) AS days_left
       FROM papers WHERE expires IS NOT NULL AND (expires - $1::date) = ANY($2)`,
    [today, PAPER_WARNINGS],
  );
  const fresh = rows.filter((r) => !given.has(`${r.id}@${r.expires}@${r.days_left}`));
  if (!fresh.length) return 0;
  for (const r of fresh) given.add(`${r.id}@${r.expires}@${r.days_left}`);
  // Remembered first, so a failure can't make it repeat every few seconds.
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ('paper_warnings', $1) ON CONFLICT (key) DO UPDATE SET value = $1`,
    [JSON.stringify([...given].slice(-500))],
  );
  const grownUps = (await pool.query(`SELECT id FROM "user" ORDER BY "createdAt"`)).rows;
  let count = 0;
  for (const r of fresh) {
    const whose = r.person ? `${r.person}'s ${r.title}` : r.title;
    const d = new Date(r.expires + "T12:00:00");
    const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", o);
    const on = `${part({ weekday: "long" })} ${d.getDate()} ${part({ month: "long" })} ${d.getFullYear()}`;
    const text = `📄 ${whose} runs out in ${r.days_left} days, on ${on}. Time to renew it.`;
    for (const u of grownUps) {
      const thread = await pool.query(
        `SELECT t.id FROM threads t WHERE t.user_id = $1
           ORDER BY GREATEST(t.created_at, COALESCE((SELECT max(m.created_at) FROM messages m WHERE m.thread_id = t.id), t.created_at)) DESC, t.id DESC LIMIT 1`,
        [u.id],
      );
      const threadId = thread.rows[0]?.id ?? (await pool.query(`INSERT INTO threads (user_id) VALUES ($1) RETURNING id`, [u.id])).rows[0].id;
      await pool.query(`INSERT INTO messages (user_id, thread_id, sender, text) VALUES ($1, $2, 'buddy', $3)`, [u.id, threadId, text]);
      await tell(u.id, text, `paper-${r.id}-${r.days_left}`);
      count++;
    }
  }
  return count;
}
