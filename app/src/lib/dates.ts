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
  return fromIso(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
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
