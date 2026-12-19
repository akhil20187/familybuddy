// Signing in to the operator page (/admin) with OPERATOR_PASSWORD, and signing out again.
// A signed cookie, so there's a Sign out button (a browser's built-in password box has none).
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const COOKIE = "fb_operator";
const DAYS_30 = 30 * 24 * 60 * 60 * 1000;

const keyFor = (password: string) => createHash("sha256").update(`operator-session:${password}`).digest();
const sign = (password: string, expires: number) => createHmac("sha256", keyFor(password)).update(String(expires)).digest("hex");

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The password typed on the sign-in page, compared without giving away how much of it was right. */
export function rightPassword(typed: string, password: string) {
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  return same(hash(typed), hash(password));
}

/** A new session, good for 30 days. Changing OPERATOR_PASSWORD signs everyone out. */
export function newSession(password: string, now = Date.now()) {
  const expires = now + DAYS_30;
  return { value: `${expires}.${sign(password, expires)}`, maxAge: DAYS_30 / 1000 };
}

export function validSession(password: string, value: string | undefined, now = Date.now()) {
  const [expires, mac] = (value ?? "").split(".");
  const when = Number(expires);
  if (!mac || !Number.isFinite(when) || when < now) return false;
  return same(mac, sign(password, when));
}

/** At most 10 wrong passwords per address in 15 minutes. */
export function wrongTries() {
  const tries = new Map<string, number[]>();
  const WINDOW = 15 * 60 * 1000;
  return {
    blocked(address: string, now = Date.now()) {
      const recent = (tries.get(address) ?? []).filter((t) => t > now - WINDOW);
      tries.set(address, recent);
      return recent.length >= 10;
    },
    add(address: string, now = Date.now()) {
      tries.set(address, [...(tries.get(address) ?? []), now]);
    },
  };
}

export type FamilyStats = { people: number; lastActive: string | null; messagesThisWeek: number; activeThisWeek: number };

/** Ask a family's Family Buddy for its counts (see server/src/stats.ts). Nothing if it doesn't answer. */
export async function fetchStats(url: string, code: string): Promise<FamilyStats | null> {
  try {
    const res = await fetch(`${url}/api/stats`, { headers: { authorization: `Bearer ${code}` }, signal: AbortSignal.timeout(4_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as FamilyStats;
    return typeof body.people === "number" ? body : null;
  } catch {
    return null;
  }
}
