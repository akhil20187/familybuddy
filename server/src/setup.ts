// The admin's one-time sign-in link: PUBLIC_URL/setup/<ADMIN_SETUP_CODE>.
// Used when a Family Buddy is made for a family by the hosted sign-up: nobody types an admin
// password into a settings page, the family's admin opens the emailed link and picks their own.
// The link works once. After that (or after an erase or import) it is closed for good.
// If the admin forgets their password, the hosted sign-up gives the server a new ADMIN_SETUP_CODE
// and emails a fresh link: each code works once, so a new code opens a new link.
import { createHash, timingSafeEqual } from "node:crypto";
import type { Hono } from "hono";
import type pg from "pg";
import { setPassword, type Auth } from "./auth.js";
import type { Config } from "./config.js";

export const SETUP_GONE = "This sign-in link has already been used. Sign in with your username and password.";
const DONE_KEY = "admin_setup_done";

function sameCode(typed: string, real: string) {
  const a = Buffer.from(typed);
  const b = Buffer.from(real);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** What's stored for a used code: a fingerprint, never the code itself. */
const mark = (code: string) => createHash("sha256").update(code).digest("hex");

/** Whether this code's link has been used (or closed by an erase or import). */
export async function setupDone(pool: pg.Pool, code: string) {
  const { rows } = await pool.query(`SELECT value FROM settings WHERE key = $1`, [DONE_KEY]);
  return rows.length === 1 && rows[0].value === mark(code);
}

/** Close this code's link for good. True only for the first caller, so two clicks at once can't both use it. */
export async function markSetupDone(pool: pg.Pool | pg.PoolClient, code: string) {
  const { rowCount } = await pool.query(
    `INSERT INTO settings (key, value) VALUES ($1, to_jsonb($2::text))
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE settings.value IS DISTINCT FROM EXCLUDED.value`,
    [DONE_KEY, mark(code)],
  );
  return rowCount === 1;
}

/**
 * Older versions only noted that the link was used, not which code. Count that as the code this
 * server starts with, so an old used link stays closed and only a new code opens a new link.
 */
export async function upgradeSetupMark(pool: pg.Pool, code: string | undefined) {
  await pool.query(
    `UPDATE settings SET value = to_jsonb($2::text) WHERE key = $1 AND NOT (jsonb_typeof(value) = 'string' AND value #>> '{}' ~ '^[0-9a-f]{64}$')`,
    [DONE_KEY, mark(code ?? "")],
  );
}

export function setupRoutes(app: Hono, { pool, auth, config }: { pool: pg.Pool; auth: Auth; config: Config }) {
  const linkWorks = async (code: string) =>
    Boolean(config.adminSetupCode) && sameCode(code, config.adminSetupCode!) && !(await setupDone(pool, code));

  app.get("/api/setup/:code", async (c) => c.json({ valid: await linkWorks(c.req.param("code")) }));

  app.post("/api/setup", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const code = String(body.code ?? "");
    const name = String(body.name ?? "").split(/\s+/).filter(Boolean).join(" ");
    const password = String(body.password ?? "");
    if (!name || name.length > 40) return c.json({ error: "Please type your name." }, 400);
    if (password.length < 8) return c.json({ error: "The password needs at least 8 characters." }, 400);
    if (!(await linkWorks(code))) return c.json({ error: SETUP_GONE }, 410);
    const admin = await pool.query(`SELECT id FROM "user" WHERE username = $1`, [config.adminUsername]);
    if (!admin.rows[0]) return c.json({ error: "Family Buddy is still starting. Try again in a minute." }, 503);
    // Closed first, so a second click at the same moment is turned away.
    if (!(await markSetupDone(pool, code))) return c.json({ error: SETUP_GONE }, 410);
    const userId = admin.rows[0].id;
    await setPassword(auth, pool, userId, password);
    await pool.query(`UPDATE "user" SET name = $1, "updatedAt" = now() WHERE id = $2`, [name, userId]);
    const signedIn = await auth.api.signInUsername({
      body: { username: config.adminUsername, password },
      returnHeaders: true,
    });
    for (const cookie of signedIn.headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
    return c.json({ me: { id: userId, name, username: config.adminUsername, role: "admin" } }, 201);
  });
}
