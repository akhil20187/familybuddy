// The server's own tables (Better Auth makes its own, see auth.ts).
import type pg from "pg";
import { createPushTables } from "./push.js";
import { createCalendarLinkTables } from "./calendarLinks.js";

export async function createTables(pool: pg.Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_resets (
      code        text PRIMARY KEY,
      user_id     text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      created_by  text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      expires_at  timestamptz NOT NULL,
      used_at     timestamptz
    );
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
    -- Each person's separate chats with Buddy. The first one ("legacy") holds everything said
    -- before chats could be split, and Buddy keeps reading its old history for it.
    -- Profile photos: "user:<account id>" for grown-ups, "person:<id>" for kids kept by Buddy.
    CREATE TABLE IF NOT EXISTS photos (
      key         text PRIMARY KEY,
      mime        text NOT NULL,
      data        bytea NOT NULL,
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    -- Family papers: important files (passports, insurance…) kept for the grown-ups.
    CREATE TABLE IF NOT EXISTS papers (
      id          serial PRIMARY KEY,
      title       text NOT NULL,
      person      text NOT NULL DEFAULT '',
      expires     date,
      filename    text NOT NULL,
      mime        text NOT NULL,
      data        bytea NOT NULL,
      added_by    text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    -- The family iPad: a grown-up turns a device into it once; kids then pick themselves on it.
    CREATE TABLE IF NOT EXISTS devices (
      id          serial PRIMARY KEY,
      token_hash  text UNIQUE NOT NULL,
      made_by     text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    -- Which kid is using a family iPad right now (one at a time per iPad).
    CREATE TABLE IF NOT EXISTS kid_sessions (
      token_hash  text PRIMARY KEY,
      device_id   integer NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      person_id   text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    -- The logins vault: website logins the admin saved for Buddy. Passwords locked with DATA_KEY.
    CREATE TABLE IF NOT EXISTS logins (
      id          serial PRIMARY KEY,
      name        text NOT NULL,
      url         text NOT NULL,
      username    text NOT NULL,
      password    text NOT NULL,
      added_by    text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS logins_by_name ON logins (lower(name));
    CREATE TABLE IF NOT EXISTS threads (
      id          serial PRIMARY KEY,
      user_id     text NOT NULL,
      title       text,
      created_at  timestamptz NOT NULL DEFAULT now(),
      legacy      boolean NOT NULL DEFAULT false
    );
    CREATE INDEX IF NOT EXISTS threads_by_user ON threads (user_id, id);
    CREATE UNIQUE INDEX IF NOT EXISTS one_legacy_thread ON threads (user_id) WHERE legacy;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS thread_id integer REFERENCES threads(id) ON DELETE CASCADE;
    -- A question from Buddy with buttons (Yes / Always allow / No): Buddy's number for it,
    -- the buttons it offers, and open, yes, always, no, late or closed.
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS ask_id text;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS ask_choices text;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS ask_state text;
    CREATE INDEX IF NOT EXISTS messages_by_thread ON messages (thread_id, id);
    -- Files Buddy sent into a chat (see chatFiles.ts), kept with their message.
    CREATE TABLE IF NOT EXISTS chat_files (
      message_id  integer PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      filename    text NOT NULL,
      mime        text NOT NULL,
      size        integer NOT NULL,
      data        bytea NOT NULL
    );
    -- A Family paper Buddy sent: a link, not a copy, so a removed paper is gone from chats too.
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS paper_id integer;
    -- A grown-up deleted this message's file (Me → Files); the message says so.
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS file_removed boolean NOT NULL DEFAULT false;
    -- A message from Buddy for several people at once (see pollOutbox): who already has their copy.
    CREATE TABLE IF NOT EXISTS group_deliveries (
      outbox_id  integer NOT NULL,
      user_id    text NOT NULL,
      PRIMARY KEY (outbox_id, user_id)
    );
  `);
  await createPushTables(pool);
  await createCalendarLinkTables(pool);
  await moveOldMessagesIntoThreads(pool);
}

/** Messages from before threads existed go into a first thread per person, so nothing is lost. */
export async function moveOldMessagesIntoThreads(pool: pg.Pool) {
  await pool.query(`
    INSERT INTO threads (user_id, title, created_at, legacy)
      SELECT user_id, 'Me and Buddy', min(created_at), true FROM messages WHERE thread_id IS NULL GROUP BY user_id
      ON CONFLICT (user_id) WHERE legacy DO NOTHING;
    UPDATE messages m SET thread_id = t.id FROM threads t
      WHERE m.thread_id IS NULL AND t.user_id = m.user_id AND t.legacy;
  `);
}

/** Empty every table. Only for the automatic checks. */
export async function wipe(pool: pg.Pool) {
  await pool.query(`TRUNCATE calendar_links, calendar_links_gone, password_resets, invites, messages, group_deliveries, push_devices, notify_prefs, push_waiting, threads, photos, papers, logins, kid_sessions, devices, outbox_cursor, settings, session, account, verification, "user" CASCADE`);
}
