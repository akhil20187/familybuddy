// The sign-up's own table: who asked for a Family Buddy, and how far along theirs is.
// It holds no family data: that lives only in each family's own Family Buddy.
import type pg from "pg";

export type Status = "waiting" | "building" | "ready" | "failed" | "declined" | "removed";

export type Family = {
  id: number;
  email: string;
  family_name: string;
  note: string;
  /** The address they picked: "raos" for raos.fambuddy.app. Also names their box on the host. */
  slug: string;
  status: Status;
  ref: string | null;
  url: string | null;
  /** The admin's one-time sign-in link, kept so the email can be sent again. Dead once used. */
  setup_link: string | null;
  error: string | null;
  created_at: Date;
  updated_at: Date;
};

export async function createTables(pool: pg.Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS families (
      id           serial PRIMARY KEY,
      email        text NOT NULL,
      family_name  text NOT NULL,
      note         text NOT NULL DEFAULT '',
      slug         text NOT NULL,
      status       text NOT NULL DEFAULT 'waiting',
      ref          text,
      url          text,
      setup_link   text,
      error        text,
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS families_by_email ON families (lower(email));
    -- An address is free again once its family is declined or removed; otherwise only one family has it.
    ALTER TABLE families DROP CONSTRAINT IF EXISTS families_slug_key;
    CREATE UNIQUE INDEX IF NOT EXISTS families_address_in_use ON families (slug) WHERE status NOT IN ('declined', 'removed');
  `);
  // A build cut short by a restart won't finish by itself.
  await pool.query(
    `UPDATE families SET status = 'failed', error = 'Stopped part-way because the sign-up restarted. Try again.', updated_at = now()
      WHERE status = 'building'`,
  );
}

export async function getFamily(pool: pg.Pool, id: number): Promise<Family | undefined> {
  const { rows } = await pool.query(`SELECT * FROM families WHERE id = $1`, [id]);
  return rows[0];
}

export async function updateFamily(pool: pg.Pool, id: number, changes: Partial<Omit<Family, "id" | "created_at">>) {
  const keys = Object.keys(changes);
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
  await pool.query(`UPDATE families SET ${sets}, updated_at = now() WHERE id = $1`, [id, ...keys.map((k) => (changes as any)[k])]);
}
