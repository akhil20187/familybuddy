// The family calendar as a calendar file (.ics), for phones to subscribe to (see calendarLinks.ts).
// iPhone, Google Calendar and Outlook all read this format. Each event keeps the same id from one
// check to the next, so a changed event changes on the phone instead of showing up twice.

/** One event as Buddy keeps it (bot/family_calendar.py). */
export type SavedEvent = {
  id: string;
  title: string;
  date: string;
  end_date?: string;
  time?: string;
  end_time?: string;
  who?: string[];
  repeat?: string;
  kind?: string;
  place?: string;
  link?: string;
  note?: string;
  private?: boolean;
};

export type FeedOptions = {
  /** What the calendar is called on the phone, like "Sharma Family". */
  name: string;
  /** The family's time zone, like "Asia/Kolkata". Without one, times are shown as they are on each phone. */
  tz?: string;
  /** Show where each event is (places, addresses). */
  places: boolean;
  /** Show notes and class links. */
  notes: boolean;
  now: Date;
};

/** Events from this many days back are kept on phones; older ones drop off. */
export const DAYS_BACK = 92;
/** And this many days ahead. Repeating events are always included. */
export const DAYS_AHEAD = 366;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ID = /^[0-9A-Za-z]{1,32}$/;
// Characters that have no place in a calendar file (control characters, and Unicode's own line breaks).
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u2028\u2029]/g;

/** Text made safe for a calendar file: odd characters dropped, backslashes, commas, semicolons and line breaks escaped. */
export function escapeText(text: string): string {
  return text
    .replace(CONTROL, " ")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Long lines are split at 75 bytes, each following piece starting with a space (the file format's rule). */
export function fold(line: string): string {
  const pieces: string[] = [];
  let piece = "";
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    const limit = pieces.length ? 74 : 75; // later pieces lose one byte to the leading space
    if (bytes + size > limit) {
      pieces.push(piece);
      piece = "";
      bytes = 0;
    }
    piece += ch;
    bytes += size;
  }
  pieces.push(piece);
  return pieces.join("\r\n ");
}

/** A real day written YYYY-MM-DD (not 2026-13-45). */
export function isRealDay(day: unknown): day is string {
  if (typeof day !== "string" || !DAY.test(day)) return false;
  const d = new Date(day + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value : value == null ? "" : String(value)).trim().slice(0, max);

/**
 * An event from Buddy's file, checked and tidied, or null when it can't be shown (no real date,
 * no usable id). Buddy checks events when they're saved, but the file can be edited by hand.
 */
export function tidyEvent(raw: unknown): SavedEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  const id = text(e.id, 64);
  if (!ID.test(id) || !isRealDay(e.date)) return null;
  const who = Array.isArray(e.who) ? e.who : typeof e.who === "string" ? e.who.split(",") : [];
  return {
    id,
    title: text(e.title, 200) || "Event",
    date: e.date,
    end_date: isRealDay(e.end_date) ? e.end_date : "",
    time: typeof e.time === "string" && TIME.test(e.time) ? e.time : "",
    end_time: typeof e.end_time === "string" && TIME.test(e.end_time) ? e.end_time : "",
    who: who.map((name) => text(name, 40)).filter(Boolean).slice(0, 12),
    repeat: text(e.repeat, 10),
    kind: text(e.kind, 20),
    place: text(e.place, 300),
    link: text(e.link, 500),
    note: text(e.note, 1000),
    // Anything that looks like "private" counts, so a private event never shows by mistake.
    private: Boolean(e.private),
  };
}

const compact = (day: string) => day.replace(/-/g, "");
const addDays = (when: Date, days: number) => new Date(when.getTime() + days * 86_400_000).toISOString().slice(0, 10);
const utcStamp = (when: Date) => when.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** A day and a number of minutes from its midnight (can run past midnight), as a calendar-file time. */
function stampAt(day: string, minutes: number): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCMinutes(minutes);
  return d.toISOString().slice(0, 16).replace(/[-:]/g, "") + "00";
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The title on the phone: who it's for in front ("Aarav · Swim class"), unless the title already names them. */
export function titleFor(event: SavedEvent): string {
  if (event.private) return "Busy";
  const title = event.title.trim();
  // Whole words only: "Al" isn't named by "Dental appointment", but "Mira" is by "Mira's birthday".
  const named = (name: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(name)}($|[^\\p{L}\\p{N}])`, "iu").test(title);
  const missing = (event.who ?? []).filter((name) => name && !named(name));
  return missing.length ? `${missing.join(", ")} · ${title}` : title;
}

const yearly = (event: SavedEvent) => event.repeat === "yearly" || event.kind === "birthday" || event.kind === "anniversary";
const repeats = (event: SavedEvent) => event.repeat === "weekly" || yearly(event);

/** Whether an event belongs on phones right now: recent or coming up, or repeating. */
export function inWindow(event: SavedEvent, now: Date): boolean {
  const from = addDays(now, -DAYS_BACK);
  const to = addDays(now, DAYS_AHEAD);
  if (event.date > to) return false;
  if (repeats(event)) return true;
  return (event.end_date || event.date) >= from;
}

/** A class link the phone can open, or nothing (only http and https, written out safely). */
function safeUrl(link: string | undefined): string {
  if (!link) return "";
  try {
    const url = new URL(link);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

/** When an event starts and ends, as calendar-file lines. */
function whenLines(event: SavedEvent, zone: string): string[] {
  // Weekly and yearly events happen on one day each time, as Buddy shows them; an end day on one is ignored.
  // An end day the same as the start (or before it) means no end day.
  const endDay = !repeats(event) && event.end_date && event.end_date > event.date ? event.end_date : "";
  if (!event.time) {
    // All day: the end is the day after the last day.
    return [`DTSTART;VALUE=DATE:${compact(event.date)}`, `DTEND;VALUE=DATE:${stampAt(endDay || event.date, 24 * 60).slice(0, 8)}`];
  }
  const start = minutesOf(event.time);
  const endOn = endDay || event.date;
  let end: number;
  if (endDay) {
    // Over several days: until the end time on the last day, or the end of that day.
    end = event.end_time ? minutesOf(event.end_time) : 24 * 60;
  } else if (event.end_time && minutesOf(event.end_time) > start) {
    end = minutesOf(event.end_time);
  } else if (event.end_time && minutesOf(event.end_time) < start) {
    // 22:00 to 01:00 runs past midnight.
    end = minutesOf(event.end_time) + 24 * 60;
  } else {
    // No end time: an hour (past midnight if it starts late).
    end = start + 60;
  }
  if (endOn === event.date && end <= start) end = start + 60;
  return [`DTSTART${zone}:${stampAt(event.date, start)}`, `DTEND${zone}:${stampAt(endOn, end)}`];
}

function eventLines(event: SavedEvent, opts: FeedOptions, stamp: string): string[] {
  const lines = ["BEGIN:VEVENT", `UID:${event.id}@familybuddy`, `DTSTAMP:${stamp}`];
  lines.push(...whenLines(event, opts.tz ? `;TZID=${opts.tz}` : ""));
  if (yearly(event)) {
    // Born on 29 February: the last day of February every year, as Buddy does.
    lines.push(event.date.endsWith("-02-29") ? "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1" : "RRULE:FREQ=YEARLY");
  } else if (event.repeat === "weekly") {
    lines.push("RRULE:FREQ=WEEKLY");
  }
  lines.push(`SUMMARY:${escapeText(titleFor(event))}`);
  if (event.private) {
    lines.push("CLASS:PRIVATE");
  } else {
    if (opts.places && event.place) lines.push(`LOCATION:${escapeText(event.place)}`);
    if (opts.notes) {
      const url = safeUrl(event.link);
      const about = [event.note, url].filter(Boolean).join("\n");
      if (about) lines.push(`DESCRIPTION:${escapeText(about)}`);
      if (url) lines.push(`URL:${url}`);
    }
  }
  // A whole-day event (a holiday, a birthday) doesn't make anyone look busy; a timed one does.
  lines.push(event.time ? "TRANSP:OPAQUE" : "TRANSP:TRANSPARENT", "END:VEVENT");
  return lines;
}

// ---- Time zones ----

/** The offset from UTC, in minutes, of a time zone at a moment. */
const clocks = new Map<string, Intl.DateTimeFormat>();
function offsetAt(tz: string, when: Date): number {
  let clock = clocks.get(tz);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    clocks.set(tz, clock);
  }
  const parts = Object.fromEntries(clock.formatToParts(when).map((p) => [p.type, p.value]));
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return Math.round((local - Math.floor(when.getTime() / 60_000) * 60_000) / 60_000);
}

const asOffset = (minutes: number) => {
  const sign = minutes < 0 ? "-" : "+";
  const m = Math.abs(minutes);
  return `${sign}${String(Math.floor(m / 60)).padStart(2, "0")}${String(m % 60).padStart(2, "0")}`;
};

type Change = { at: Date; from: number; to: number };

/** Every clock change in a zone during one year. */
const yearChanges = new Map<string, Change[]>();
function changesIn(tz: string, year: number): Change[] {
  const key = `${tz} ${year}`;
  const known = yearChanges.get(key);
  if (known) return known;
  const changes: Change[] = [];
  let before = offsetAt(tz, new Date(Date.UTC(year, 0, 1)));
  const hours = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 3_600_000;
  for (let hour = 1; hour <= hours; hour++) {
    const at = new Date(Date.UTC(year, 0, 1) + hour * 3_600_000);
    const offset = offsetAt(tz, at);
    if (offset !== before) {
      // Narrow it down to the minute.
      let low = at.getTime() - 3_600_000;
      let high = at.getTime();
      while (high - low > 60_000) {
        const mid = Math.floor((low + high) / 120_000) * 60_000;
        if (offsetAt(tz, new Date(mid)) === before) low = mid;
        else high = mid;
      }
      changes.push({ at: new Date(high), from: before, to: offset });
      before = offset;
    }
  }
  yearChanges.set(key, changes);
  return changes;
}

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const pad = (n: number) => String(n).padStart(2, "0");
/** The wall-clock time just before a change, as the calendar file writes it. */
const localStamp = (c: Change) => {
  const local = new Date(c.at.getTime() + c.from * 60_000);
  return `${local.getUTCFullYear()}${pad(local.getUTCMonth() + 1)}${pad(local.getUTCDate())}T${pad(local.getUTCHours())}${pad(local.getUTCMinutes())}00`;
};

/** A change as a yearly rule: month, which weekday of it ("2SU", "-1SU"), and the time. */
function ruleOf(c: Change) {
  const local = new Date(c.at.getTime() + c.from * 60_000);
  const day = local.getUTCDate();
  const daysInMonth = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  const nth = day + 7 > daysInMonth ? -1 : Math.ceil(day / 7);
  return {
    month: local.getUTCMonth() + 1,
    nth,
    weekday: local.getUTCDay(),
    time: `${pad(local.getUTCHours())}${pad(local.getUTCMinutes())}00`,
    from: c.from,
    to: c.to,
  };
}

/** The first day in 1970 a rule falls on, so the rule's start matches the rule itself. */
function firstIn1970(rule: ReturnType<typeof ruleOf>): string {
  const days: number[] = [];
  for (let d = 1; d <= 31; d++) {
    const date = new Date(Date.UTC(1970, rule.month - 1, d));
    if (date.getUTCMonth() === rule.month - 1 && date.getUTCDay() === rule.weekday) days.push(d);
  }
  const day = rule.nth === -1 ? days[days.length - 1] : days[rule.nth - 1];
  return `1970${pad(rule.month)}${pad(day)}T${rule.time}`;
}

const partFor = (from: number, to: number) => (to > from ? "DAYLIGHT" : "STANDARD");

/**
 * The time zone's rules, so the phone puts each time in the right place. Phones mostly know
 * names like "Europe/London" already, but the file format asks for this, and Outlook uses it.
 * - Zones that change their clocks the same way every year (Europe, America, Australia…) get
 *   yearly rules.
 * - Zones with irregular changes (Morocco around Ramadan, rules like "the Friday before the last
 *   Sunday") get each change written out, from last year to three years ahead.
 * - Zones with no changes get their one offset.
 */
const zoneRules = new Map<string, string[]>();
export function timeZoneLines(tz: string, now: Date): string[] {
  const year = now.getUTCFullYear();
  const known = zoneRules.get(`${tz} ${year}`);
  if (known) return known;
  const years = [year - 1, year, year + 1, year + 2, year + 3];
  const perYear = years.map((y) => changesIn(tz, y));
  const lines = ["BEGIN:VTIMEZONE", `TZID:${tz}`, `X-LIC-LOCATION:${tz}`];
  const all = perYear.flat();
  const rules = perYear.map((changes) => changes.map(ruleOf));
  const sameEveryYear =
    rules.every((r) => r.length === 2) &&
    rules.every((r) => JSON.stringify(r) === JSON.stringify(rules[0]));
  if (!all.length) {
    const offset = asOffset(offsetAt(tz, now));
    lines.push("BEGIN:STANDARD", "DTSTART:19700101T000000", `TZOFFSETFROM:${offset}`, `TZOFFSETTO:${offset}`, "END:STANDARD");
  } else if (sameEveryYear) {
    for (const rule of rules[0]) {
      const part = partFor(rule.from, rule.to);
      lines.push(
        `BEGIN:${part}`,
        `DTSTART:${firstIn1970(rule)}`,
        `RRULE:FREQ=YEARLY;BYMONTH=${rule.month};BYDAY=${rule.nth}${WEEKDAYS[rule.weekday]}`,
        `TZOFFSETFROM:${asOffset(rule.from)}`,
        `TZOFFSETTO:${asOffset(rule.to)}`,
        `END:${part}`,
      );
    }
  } else {
    // Before the first change written out, the clock was at that change's "from" offset.
    const first = asOffset(all[0].from);
    lines.push("BEGIN:STANDARD", "DTSTART:19700101T000000", `TZOFFSETFROM:${first}`, `TZOFFSETTO:${first}`, "END:STANDARD");
    // Each kind of change (from one offset to another) once, with every time it happens.
    const groups = new Map<string, Change[]>();
    for (const c of all) groups.set(`${c.from} ${c.to}`, [...(groups.get(`${c.from} ${c.to}`) ?? []), c]);
    for (const [, changes] of groups) {
      const part = partFor(changes[0].from, changes[0].to);
      lines.push(`BEGIN:${part}`, `DTSTART:${localStamp(changes[0])}`);
      for (const later of changes.slice(1)) lines.push(`RDATE:${localStamp(later)}`);
      lines.push(`TZOFFSETFROM:${asOffset(changes[0].from)}`, `TZOFFSETTO:${asOffset(changes[0].to)}`, `END:${part}`);
    }
  }
  lines.push("END:VTIMEZONE");
  zoneRules.set(`${tz} ${year}`, lines);
  return lines;
}

/** The whole calendar file. Events that can't be read are left out, never the whole calendar. */
export function buildCalendar(events: unknown[], opts: FeedOptions): string {
  const name = escapeText(opts.name);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Family Buddy//Family calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${name}`,
    `NAME:${name}`,
    // How often phones should check for changes (Google decides for itself).
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  if (opts.tz) lines.push(`X-WR-TIMEZONE:${opts.tz}`, ...timeZoneLines(opts.tz, opts.now));
  const stamp = utcStamp(opts.now);
  for (const raw of Array.isArray(events) ? events : []) {
    try {
      const event = tidyEvent(raw);
      if (event && inWindow(event, opts.now)) lines.push(...eventLines(event, opts, stamp));
    } catch {
      // One odd event is skipped; everything else still reaches the phones.
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
