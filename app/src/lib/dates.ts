// Small date helpers. Dates are kept as "YYYY-MM-DD" text and times as "HH:MM" (24-hour).

export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const fromIso = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const today = () => iso(new Date());

export const addDays = (s: string, n: number) => {
  const d = fromIso(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};

/** "Today · Wed 20", "Tomorrow · Thu 21", "Sat 23 Nov". */
export function dayHeading(s: string) {
  const t = today();
  const short = fromIso(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
  if (s === t) return `Today · ${short}`;
  if (s === addDays(t, 1)) return `Tomorrow · ${short}`;
  // The year is shown whenever it isn't this year, so last year's dates never pass for this year's.
  const otherYear = s.slice(0, 4) !== t.slice(0, 4);
  return fromIso(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(otherYear ? { year: "numeric" } : {}) });
}

/** "17:30" -> "5:30 pm". */
export function niceTime(t?: string) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "am" : "pm"}`;
}

/** The weeks of a month, Monday first, as lists of "YYYY-MM-DD" (or "" for days outside the month). */
export function monthWeeks(year: number, month: number) {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const days = new Date(year, month + 1, 0).getDate();
  const cells: string[] = [...Array(lead).fill(""), ...Array.from({ length: days }, (_, i) => iso(new Date(year, month, i + 1)))];
  while (cells.length % 7) cells.push("");
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** Only plain web links may be opened with one tap (never "javascript:" or other kinds). */
export function safeLink(link?: string) {
  if (!link) return null;
  try {
    const url = new URL(link);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

/** The Monday of the week a date is in. */
export const weekStart = (s: string) => addDays(s, -((fromIso(s).getDay() + 6) % 7));

/** "mon".."sun" for a date. */
export const weekdayKey = (s: string): WeekdayKey => WEEKDAY_KEYS[(fromIso(s).getDay() + 6) % 7];

/** "16 – 22 Nov" for the week starting on a Monday. */
export function weekLabel(monday: string) {
  const a = fromIso(monday);
  const b = fromIso(addDays(monday, 6));
  const month = (d: Date) => d.toLocaleDateString(undefined, { month: "short" });
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()} – ${b.getDate()} ${month(b)}`
    : `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)}`;
}

/** "Updated today, 8:12 pm" from a saved time like "2026-11-23T20:12". */
export function updatedLabel(stamp: string | null) {
  if (!stamp) return "";
  const day = stamp.slice(0, 10);
  const when = day === today() ? "today" : day === addDays(today(), -1) ? "yesterday" : fromIso(day).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return `Updated ${when}, ${niceTime(stamp.slice(11, 16))}`;
}
