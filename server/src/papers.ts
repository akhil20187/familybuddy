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
