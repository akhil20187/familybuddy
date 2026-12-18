// The admin's one-time sign-in link: PUBLIC_URL/setup/<ADMIN_SETUP_CODE>.
// Used when a Family Buddy is made for a family by the hosted sign-up: nobody types an admin
// password into a settings page, the family's admin opens the emailed link and picks their own.
// The link works once. After that (or after an erase or import) it is closed for good.
import { timingSafeEqual } from "node:crypto";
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

export async function setupDone(pool: pg.Pool) {
  const { rowCount } = await pool.query(`SELECT 1 FROM settings WHERE key = $1`, [DONE_KEY]);
  return rowCount === 1;
}

/** Close the link for good. True only for the first caller, so two clicks at once can't both use it. */
export async function markSetupDone(pool: pg.Pool | pg.PoolClient) {
  const { rowCount } = await pool.query(
    `INSERT INTO settings (key, value) VALUES ($1, to_jsonb(now())) ON CONFLICT (key) DO NOTHING`,
    [DONE_KEY],
  );
  return rowCount === 1;
}

export function setupRoutes(app: Hono, { pool, auth, config }: { pool: pg.Pool; auth: Auth; config: Config }) {
  const linkWorks = async (code: string) =>
    Boolean(config.adminSetupCode) && sameCode(code, config.adminSetupCode!) && !(await setupDone(pool));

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
    if (!(await markSetupDone(pool))) return c.json({ error: SETUP_GONE }, 410);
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
