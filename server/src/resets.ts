// Password reset links: when a family member forgets their password, the admin makes a link
// (Me → Family → Make a reset link) and sends it to them. It works once and lasts 24 hours.
// Nothing is emailed: the family's Family Buddy never sends mail.
import { randomBytes } from "node:crypto";
import type pg from "pg";

const DAY_MS = 24 * 60 * 60 * 1000;

export const RESET_GONE = "This reset link has been used or has expired. Ask the admin for a new one.";

/** A new link for one person. Any older link for them stops working. */
export async function makeReset(pool: pg.Pool, userId: string, adminId: string) {
  const code = randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + DAY_MS);
  await pool.query(`DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, [userId]);
  await pool.query(`INSERT INTO password_resets (code, user_id, created_by, expires_at) VALUES ($1, $2, $3, $4)`, [
    code,
    userId,
    adminId,
    expiresAt,
  ]);
  return { code, expiresAt };
}

/** Who an open link is for, or nothing if it's used, expired or made up. */
export async function openReset(pool: pg.Pool | pg.PoolClient, code: string) {
  const { rows } = await pool.query(
    `SELECT r.user_id, u.name, u.username FROM password_resets r JOIN "user" u ON u.id = r.user_id
     WHERE r.code = $1 AND r.used_at IS NULL AND r.expires_at > now()`,
    [code],
  );
  return rows[0] as { user_id: string; name: string; username: string } | undefined;
}

/** Use the link up. True only for the first caller, so two clicks at once can't both use it. */
export async function claimReset(pool: pg.Pool | pg.PoolClient, code: string) {
  const { rowCount } = await pool.query(
    `UPDATE password_resets SET used_at = now() WHERE code = $1 AND used_at IS NULL AND expires_at > now()`,
    [code],
  );
  return rowCount === 1;
}
