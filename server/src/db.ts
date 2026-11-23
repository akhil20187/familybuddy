// The server's own tables (Better Auth makes its own, see auth.ts).
import type pg from "pg";

export async function createTables(pool: pg.Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS invites (
      code        text PRIMARY KEY,
      created_by  text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      expires_at  timestamptz NOT NULL,
      used_by     text,
      used_at     timestamptz
    );
    CREATE TABLE IF NOT EXISTS messages (
      id          serial PRIMARY KEY,
      user_id     text NOT NULL,
      sender      text NOT NULL CHECK (sender IN ('me', 'buddy')),
      text        text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      outbox_id   integer UNIQUE
    );
    CREATE INDEX IF NOT EXISTS messages_by_user ON messages (user_id, id);
    CREATE TABLE IF NOT EXISTS settings (
      key    text PRIMARY KEY,
      value  jsonb NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outbox_cursor (
      id       integer PRIMARY KEY CHECK (id = 1),
      last_id  integer NOT NULL
    );
  `);
}

/** Empty every table. Only for the automatic checks. */
export async function wipe(pool: pg.Pool) {
  await pool.query(`TRUNCATE invites, messages, outbox_cursor, settings, session, account, verification, "user" CASCADE`);
}
