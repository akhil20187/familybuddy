// The family's own address, which they pick at sign-up: "raos" becomes raos.fambuddy.app.
import type pg from "pg";

/** Names we keep for ourselves, or that would confuse people. */
const RESERVED = new Set([
  "www", "app", "apps", "api", "admin", "administrator", "mail", "email", "smtp", "imap", "pop", "ftp",
  "signup", "sign-up", "signin", "sign-in", "login", "logout", "join", "setup", "account", "accounts",
  "help", "support", "status", "blog", "docs", "news", "about", "home", "team", "staff", "billing",
  "pay", "payments", "dashboard", "static", "assets", "cdn", "dev", "test", "staging", "demo", "beta",
  "buddy", "familybuddy", "fambuddy", "family", "families", "official", "security", "abuse", "root", "postmaster",
]);

export type AddressCheck = { ok: true; name: string } | { ok: false; name: string; why: string };

/** Tidy what someone typed: lower case, spaces become dashes, a pasted ".fambuddy.app" is dropped. */
export function tidyAddress(typed: string, familyDomain?: string) {
  let name = typed.trim().toLowerCase();
  if (familyDomain && name.endsWith("." + familyDomain)) name = name.slice(0, -familyDomain.length - 1);
  return name.replace(/^https?:\/\//, "").replace(/\s+/g, "-");
}

/** Is it a name we can use at all (before looking at who already has it)? */
export function addressProblem(name: string): string | null {
  if (name.length < 3) return "Use at least 3 letters or numbers.";
  if (name.length > 30) return "Use 30 characters or fewer.";
  if (!/^[a-z0-9-]+$/.test(name)) return "Use only letters, numbers and dashes.";
  if (name.startsWith("-") || name.endsWith("-") || name.includes("--")) return "Dashes go between letters, one at a time.";
  if (RESERVED.has(name)) return "That one is kept for Family Buddy itself. Try another.";
  return null;
}

/** A first suggestion from the family's name: "The Raos" becomes "raos". */
export function suggestAddress(familyName: string) {
  const words = familyName.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return words.replace(/^the-/, "").slice(0, 30).replace(/-$/, "");
}

/** Free if it's well formed and no family that's waiting, being made or ready has it. */
export async function checkAddress(pool: pg.Pool, typed: string, familyDomain?: string): Promise<AddressCheck> {
  const name = tidyAddress(typed, familyDomain);
  const problem = addressProblem(name);
  if (problem) return { ok: false, name, why: problem };
  const { rowCount } = await pool.query(`SELECT 1 FROM families WHERE slug = $1 AND status NOT IN ('declined', 'removed')`, [name]);
  if (rowCount) return { ok: false, name, why: "Another family already has that one. Try another." };
  return { ok: true, name };
}
