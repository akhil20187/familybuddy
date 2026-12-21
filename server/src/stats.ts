// Counts for the hosted sign-up's operator page: how many people use this Family Buddy and
// when it was last used. Only numbers and a date, never names, chats or anything else.
// The sign-up asks with the server's ADMIN_SETUP_CODE, which only it and this server know.
// Without a setup code (a family running Family Buddy themselves) there is nothing here.
import { timingSafeEqual } from "node:crypto";
import type { Hono } from "hono";
import type pg from "pg";
import type { Config } from "./config.js";

export function statsRoutes(app: Hono, { pool, config }: { pool: pg.Pool; config: Config }) {
  app.get("/api/stats", async (c) => {
    if (!config.adminSetupCode) return c.json({ error: "Not found" }, 404);
    const given = Buffer.from(c.req.header("authorization") ?? "");
    const expected = Buffer.from(`Bearer ${config.adminSetupCode}`);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return c.json({ error: "Not allowed" }, 401);
    const { rows } = await pool.query(`
      SELECT (SELECT count(*) FROM "user")::int AS people,
             GREATEST((SELECT max("updatedAt") FROM session), (SELECT max(created_at) FROM messages WHERE sender = 'me')) AS last_active,
             (SELECT count(*) FROM messages WHERE sender = 'me' AND created_at > now() - interval '7 days')::int AS messages_7d,
             (SELECT count(DISTINCT user_id) FROM messages WHERE sender = 'me' AND created_at > now() - interval '7 days')::int AS active_7d`);
    const r = rows[0];
    return c.json({ people: r.people, lastActive: r.last_active, messagesThisWeek: r.messages_7d, activeThisWeek: r.active_7d });
  });
}
