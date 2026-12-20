// The family's name, shown in the app as "<name> Buddy".
import type pg from "pg";

/** Single spaces, and short enough for the app's header. */
export function tidyFamilyName(name: string) {
  return name.split(/\s+/).filter(Boolean).join(" ").slice(0, 30);
}

/**
 * The name typed on the hosted sign-up, saved the first time this server starts. "The Raos"
 * becomes "Raos", so the app says "Raos Buddy". A name the family already has is never replaced.
 */
export async function seedFamilyName(pool: pg.Pool, typed: string | undefined) {
  const name = tidyFamilyName((typed ?? "").trim().replace(/^the\s+/i, ""));
  if (!name) return;
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ('family_name', $1) ON CONFLICT (key) DO NOTHING`,
    [JSON.stringify({ name })],
  );
}
