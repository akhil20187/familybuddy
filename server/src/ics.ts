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

/** Text made safe for a calendar file: backslashes, commas, semicolons and line breaks escaped. */
export function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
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

const compact = (day: string) => day.replace(/-/g, "");
const dayAfter = (day: string) => {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const addDays = (when: Date, days: number) => new Date(when.getTime() + days * 86_400_000).toISOString().slice(0, 10);
const utcStamp = (when: Date) => when.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** "17:30" an hour later, stopping at 23:59 so an event never runs past midnight by accident. */
function hourLater(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return h >= 23 ? "23:59" : `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** The title on the phone: who it's for in front ("Aarav · Swim class"), unless the title already names them. */
export function titleFor(event: SavedEvent): string {
  if (event.private) return "Busy";
  const title = event.title.trim();
  const missing = (event.who ?? []).filter((name) => name && !title.toLowerCase().includes(name.toLowerCase()));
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

function eventLines(event: SavedEvent, opts: FeedOptions, stamp: string): string[] {
  if (!DAY.test(event.date) || !event.id) return [];
  const lines = ["BEGIN:VEVENT", `UID:${event.id}@familybuddy`, `DTSTAMP:${stamp}`];
  const zone = opts.tz ? `;TZID=${opts.tz}` : "";
  const time = TIME.test(event.time ?? "") ? event.time! : "";
  const endDay = event.end_date && DAY.test(event.end_date) && event.end_date >= event.date ? event.end_date : "";
  if (time) {
    let endTime = TIME.test(event.end_time ?? "") ? event.end_time! : "";
    if (!endDay && (!endTime || endTime <= time)) endTime = hourLater(time);
    const at = (day: string, t: string) => `${compact(day)}T${t.replace(":", "")}00`;
    lines.push(`DTSTART${zone}:${at(event.date, time)}`, `DTEND${zone}:${at(endDay || event.date, endTime || time)}`);
  } else {
    // All day: the end is the day after the last day.
    lines.push(`DTSTART;VALUE=DATE:${compact(event.date)}`, `DTEND;VALUE=DATE:${compact(dayAfter(endDay || event.date))}`);
  }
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
      const about = [event.note, event.link].filter(Boolean).join("\n");
      if (about) lines.push(`DESCRIPTION:${escapeText(about)}`);
      if (event.link && /^https?:\/\//i.test(event.link)) lines.push(`URL:${event.link.replace(/[\r\n]/g, "")}`);
    }
  }
  // A whole-day event (a holiday, a birthday) doesn't make anyone look busy; a timed one does.
  lines.push(time ? "TRANSP:OPAQUE" : "TRANSP:TRANSPARENT", "END:VEVENT");
  return lines;
}

/** The offset from UTC, in minutes, of a time zone at a moment. */
const clocks = new Map<string, Intl.DateTimeFormat>();
function offsetAt(tz: string, when: Date): number {
  let clock = clocks.get(tz);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    clocks.set(tz, clock);
  }
  const parts = Object.fromEntries(
    clock
      .formatToParts(when)
      .map((p) => [p.type, p.value]),
  );
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return Math.round((local - Math.floor(when.getTime() / 60_000) * 60_000) / 60_000);
}

const asOffset = (minutes: number) => {
  const sign = minutes < 0 ? "-" : "+";
  const m = Math.abs(minutes);
  return `${sign}${String(Math.floor(m / 60)).padStart(2, "0")}${String(m % 60).padStart(2, "0")}`;
};

/**
 * The time zone's rules, so the phone puts each time in the right place. Phones mostly know
 * names like "Europe/London" already, but the file format asks for this, and Outlook needs it.
 * Built from this year's clock changes (if the zone has any).
 */
const zoneRules = new Map<string, string[]>();
export function timeZoneLines(tz: string, now: Date): string[] {
  const year = now.getUTCFullYear();
  const known = zoneRules.get(`${tz} ${year}`);
  if (known) return known;
  const changes: { at: Date; from: number; to: number }[] = [];
  let before = offsetAt(tz, new Date(Date.UTC(year, 0, 1)));
  for (let hour = 1; hour <= 366 * 24; hour++) {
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
  const lines = ["BEGIN:VTIMEZONE", `TZID:${tz}`, `X-LIC-LOCATION:${tz}`];
  if (changes.length !== 2) {
    const offset = asOffset(before);
    lines.push("BEGIN:STANDARD", "DTSTART:19700101T000000", `TZOFFSETFROM:${offset}`, `TZOFFSETTO:${offset}`, "END:STANDARD");
  } else {
    for (const change of changes) {
      // The local time on the clock just before it changes, and which Sunday (or day) of the month.
      const local = new Date(change.at.getTime() + change.from * 60_000);
      const day = local.getUTCDate();
      const daysInMonth = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
      const nth = day + 7 > daysInMonth ? -1 : Math.ceil(day / 7);
      const weekday = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][local.getUTCDay()];
      const stamp = `1970${String(local.getUTCMonth() + 1).padStart(2, "0")}${String(day).padStart(2, "0")}T${String(local.getUTCHours()).padStart(2, "0")}${String(local.getUTCMinutes()).padStart(2, "0")}00`;
      const part = change.to > change.from ? "DAYLIGHT" : "STANDARD";
      lines.push(
        `BEGIN:${part}`,
        `DTSTART:${stamp}`,
        `RRULE:FREQ=YEARLY;BYMONTH=${local.getUTCMonth() + 1};BYDAY=${nth}${weekday}`,
        `TZOFFSETFROM:${asOffset(change.from)}`,
        `TZOFFSETTO:${asOffset(change.to)}`,
        `END:${part}`,
      );
    }
  }
  lines.push("END:VTIMEZONE");
  zoneRules.set(`${tz} ${year}`, lines);
  return lines;
}

/** The whole calendar file. */
export function buildCalendar(events: SavedEvent[], opts: FeedOptions): string {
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
  for (const event of events) if (inWindow(event, opts.now)) lines.push(...eventLines(event, opts, stamp));
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
