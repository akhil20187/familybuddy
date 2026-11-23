// The logins vault: website logins the admin saves in Me → Logins for Buddy, for any grown-up's
// chats to use (like the school portal).
//
// Passwords are locked with DATA_KEY (like the AI keys) and never sent back to the app.
// The whole list is handed to Buddy over its private door (PUT /logins), where it is kept in
// memory only; Buddy fills a site's sign-in form through agent-browser without the AI model
// ever seeing the password. If Buddy restarts, syncLogins hands the list over again.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { Config } from "./config.js";
import { scramble, unscramble } from "./secrets.js";

export class LoginError extends Error {
  constructor(public status: 404 | 409 | 422 | 503, message: string) {
    super(message);
  }
}

const tidy = (v: unknown, most: number) => String(v ?? "").split(/\s+/).filter(Boolean).join(" ").slice(0, most);
const WEB_ADDRESS = /^https:\/\/[^\s]+$/;

async function bumpVersion(pool: pg.Pool) {
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ('logins_version', $1) ON CONFLICT (key) DO UPDATE SET value = $1`,
    [JSON.stringify(randomUUID())],
  );
}

/** For the admin's screen: never a password. */
export async function loginsForScreen(pool: pg.Pool) {
  const { rows } = await pool.query(`SELECT id, name, url, username, updated_at FROM logins ORDER BY lower(name)`);
  return rows.map((r) => ({ id: r.id, name: r.name, url: r.url, username: r.username, updatedAt: r.updated_at }));
}

export async function addLogin(pool: pg.Pool, config: Config, by: string, input: Record<string, unknown>) {
  if (!config.dataKey) throw new LoginError(503, "DATA_KEY is missing from the server's .env, so logins can't be stored safely.");
  const name = tidy(input.name, 60);
  const url = String(input.url ?? "").trim();
  const username = String(input.username ?? "").trim().slice(0, 200);
  const password = String(input.password ?? "");
  if (!name || !username || !password) throw new LoginError(422, "Fill in the name, the username and the password.");
  if (!WEB_ADDRESS.test(url)) throw new LoginError(422, "The sign-in page's address must start with https://");
  const taken = await pool.query(`SELECT 1 FROM logins WHERE lower(name) = lower($1)`, [name]);
  if (taken.rows[0]) throw new LoginError(409, `There's already a login called ${name}.`);
  await pool.query(
    `INSERT INTO logins (name, url, username, password, added_by) VALUES ($1, $2, $3, $4, $5)`,
    [name, url, username, scramble(password, config.dataKey), by],
  );
  await bumpVersion(pool);
}

export async function changeLogin(pool: pg.Pool, config: Config, id: number, input: Record<string, unknown>) {
  if (!config.dataKey) throw new LoginError(503, "DATA_KEY is missing from the server's .env, so logins can't be stored safely.");
  const { rows } = await pool.query(`SELECT * FROM logins WHERE id = $1`, [id]);
  if (!rows[0]) throw new LoginError(404, "That login isn't here.");
  const old = rows[0];
  const name = "name" in input ? tidy(input.name, 60) : old.name;
  const url = "url" in input ? String(input.url ?? "").trim() : old.url;
  const username = "username" in input ? String(input.username ?? "").trim().slice(0, 200) : old.username;
  const password = String(input.password ?? "");
  if (!name || !username) throw new LoginError(422, "Fill in the name and the username.");
  if (!WEB_ADDRESS.test(url)) throw new LoginError(422, "The sign-in page's address must start with https://");
  const taken = await pool.query(`SELECT 1 FROM logins WHERE lower(name) = lower($1) AND id <> $2`, [name, id]);
  if (taken.rows[0]) throw new LoginError(409, `There's already a login called ${name}.`);
  await pool.query(
    `UPDATE logins SET name = $2, url = $3, username = $4, password = $5, updated_at = now() WHERE id = $1`,
    // An empty password box keeps the saved password.
    [id, name, url, username, password ? scramble(password, config.dataKey) : old.password],
  );
  await bumpVersion(pool);
}

export async function removeLogin(pool: pg.Pool, id: number) {
  const { rowCount } = await pool.query(`DELETE FROM logins WHERE id = $1`, [id]);
  if (!rowCount) throw new LoginError(404, "That login isn't here.");
  await bumpVersion(pool);
}

/** Hand every login, with its real password, to Buddy's memory over the private door. */
export async function pushLogins(pool: pg.Pool, config: Config) {
  if (!config.dataKey) return;
  const [{ rows }, version, admins] = await Promise.all([
    pool.query(`SELECT name, url, username, password FROM logins ORDER BY id`),
    pool.query(`SELECT value FROM settings WHERE key = 'logins_version'`),
    // Who may use them: any grown-up in the family (kids have no accounts, so never them).
    pool.query(`SELECT id FROM "user"`),
  ]);
  const res = await fetch(`${config.botUrl}/logins`, {
    method: "PUT",
    headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
    body: JSON.stringify({
      // Changes when a login changes or someone joins the family, so Buddy is always up to date.
      version: `${version.rows[0]?.value ?? "none"}/${admins.rows.length}`,
      users: admins.rows.map((r) => r.id),
      logins: rows.map((r) => ({ name: r.name, url: r.url, username: r.username, password: unscramble(r.password, config.dataKey!) })),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`bot answered ${res.status}`);
}

/** If Buddy restarted and forgot the logins (or never had this version), hand them over again. */
export async function syncLogins(pool: pg.Pool, config: Config) {
  const saved = (await pool.query(`SELECT value FROM settings WHERE key = 'logins_version'`)).rows[0]?.value;
  if (!saved) return;
  const people = Number((await pool.query(`SELECT count(*) FROM "user"`)).rows[0].count);
  const version = `${saved}/${people}`;
  const res = await fetch(`${config.botUrl}/health`, { signal: AbortSignal.timeout(5_000) });
  const health = (await res.json()) as { logins_version?: string | null };
  if (health.logins_version !== version) await pushLogins(pool, config);
}
