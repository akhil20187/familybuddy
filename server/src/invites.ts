// Invite codes: made by the admin, each works once and lasts 7 days.
import { randomInt } from "node:crypto";
import type pg from "pg";

// No look-alikes: no 0/O, no 1/I/L.
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const INVITE_GONE = "This invite has been used or has expired. Ask for a new one.";

export function newCode() {
  const pick = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  return `${pick()}-${pick()}`;
}

/** Tidy what someone typed: upper case, and the dash put back if they left it out. */
export function tidyCode(typed: string) {
  const bare = typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return bare.length === 8 ? `${bare.slice(0, 4)}-${bare.slice(4)}` : typed.toUpperCase().trim();
}

export async function makeInvite(pool: pg.Pool, adminId: string) {
  const code = newCode();
  const expiresAt = new Date(Date.now() + WEEK_MS);
  await pool.query(`INSERT INTO invites (code, created_by, expires_at) VALUES ($1, $2, $3)`, [code, adminId, expiresAt]);
  return { code, expiresAt };
}

export async function listInvites(pool: pg.Pool) {
  const { rows } = await pool.query(`
    SELECT i.code, i.created_at, i.expires_at, i.used_at, u.name AS used_by_name,
           CASE WHEN i.used_at IS NOT NULL THEN 'used'
                WHEN i.expires_at <= now() THEN 'expired'
                ELSE 'open' END AS status
    FROM invites i LEFT JOIN "user" u ON u.id = i.used_by
    ORDER BY i.created_at DESC`);
  return rows.map((r) => ({
    code: r.code,
    status: r.status as "open" | "used" | "expired",
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    usedAt: r.used_at,
    usedBy: r.used_by_name,
  }));
}

export async function isOpen(pool: pg.Pool, code: string) {
  const { rowCount } = await pool.query(
    `SELECT 1 FROM invites WHERE code = $1 AND used_at IS NULL AND expires_at > now()`,
    [tidyCode(code)],
  );
  return rowCount === 1;
}

/** Mark the invite used. False if someone else used it first, or it has run out. */
export async function claim(client: pg.PoolClient, code: string, userId: string) {
  const { rowCount } = await client.query(
    `UPDATE invites SET used_by = $2, used_at = now()
     WHERE code = $1 AND used_at IS NULL AND expires_at > now()`,
    [tidyCode(code), userId],
  );
  return rowCount === 1;
}
