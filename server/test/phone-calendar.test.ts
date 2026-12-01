// The family calendar on people's phones: each grown-up's private link, what the calendar file
// holds, and the safety around the links (see calendarLinks.ts and ics.ts).
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createServer, type Server } from "../src/app.js";
import { appName, BUSY_PER_HOUR, calendarName, reachableFromInternet } from "../src/calendarLinks.js";
import { buildCalendar, escapeText, fold, inWindow, tidyEvent, timeZoneLines, titleFor, type SavedEvent } from "../src/ics.js";
import type { Device } from "../src/push.js";
import { client, joinAs, signInAdmin, startFakeBot, testConfig, type FakeBot } from "./helpers.js";

const NOW = new Date("2026-11-29T06:00:00Z");
const opts = { name: "Sharma Family", tz: "Asia/Kolkata", places: false, notes: false, now: NOW };
/** The event blocks of a calendar file, each as its lines. */
const eventsIn = (ics: string) =>
  ics.replace(/\r\n /g, "").split("BEGIN:VEVENT").slice(1).map((block) => block.split("END:VEVENT")[0].trim().split("\r\n"));

describe("the calendar file", () => {
  test("is named after the family, in the family's time zone, with each event keeping its id", () => {
    const ics = buildCalendar([{ id: "e1", title: "Sports day", date: "2026-12-05", time: "08:00", end_time: "12:30" }], opts);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("X-WR-CALNAME:Sharma Family");
    expect(ics).toContain("X-WR-TIMEZONE:Asia/Kolkata");
    expect(ics).toContain("TZOFFSETTO:+0530");
    const [lines] = eventsIn(ics);
    expect(lines).toEqual(expect.arrayContaining([
      "UID:e1@familybuddy",
      "DTSTART;TZID=Asia/Kolkata:20261205T080000",
      "DTEND;TZID=Asia/Kolkata:20261205T123000",
      "SUMMARY:Sports day",
      "TRANSP:OPAQUE",
    ]));
  });

  test("names who an event is for, unless the title already does", () => {
    expect(titleFor({ id: "a", title: "Swim class", date: "2026-12-01", who: ["Aarav"] })).toBe("Aarav · Swim class");
    expect(titleFor({ id: "a", title: "Mira's birthday", date: "2026-12-01", who: ["Mira"] })).toBe("Mira's birthday");
    expect(titleFor({ id: "a", title: "Diwali holiday", date: "2026-12-01", who: [] })).toBe("Diwali holiday");
    expect(titleFor({ id: "a", title: "Park", date: "2026-12-01", who: ["Aarav", "Mira"] })).toBe("Aarav, Mira · Park");
  });

  test("weekly classes and birthdays repeat; 29 February birthdays come every year", () => {
    const ics = buildCalendar([
      { id: "w", title: "Swim class", date: "2025-01-06", time: "17:00", repeat: "weekly", who: ["Aarav"] },
      { id: "b", title: "Mira's birthday", date: "2016-02-29", kind: "birthday", repeat: "yearly", who: ["Mira"] },
      { id: "y", title: "Wedding anniversary", date: "2010-05-12", kind: "anniversary", repeat: "yearly" },
    ], opts);
    const [weekly, birthday, anniversary] = eventsIn(ics);
    expect(weekly).toContain("RRULE:FREQ=WEEKLY");
    expect(weekly).toContain("DTEND;TZID=Asia/Kolkata:20250106T180000"); // no end time: an hour
    expect(birthday).toEqual(expect.arrayContaining([
      "DTSTART;VALUE=DATE:20160229", "DTEND;VALUE=DATE:20160301", "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1", "TRANSP:TRANSPARENT",
    ]));
    expect(anniversary).toContain("RRULE:FREQ=YEARLY");
  });

  test("events over several days run to the end of the last day", () => {
    const [allDay, timed] = eventsIn(buildCalendar([
      { id: "h", title: "Winter break", date: "2026-12-24", end_date: "2027-01-02" },
      { id: "t", title: "School trip", date: "2026-12-10", end_date: "2026-12-12", time: "07:00", end_time: "18:00" },
    ], opts));
    expect(allDay).toEqual(expect.arrayContaining(["DTSTART;VALUE=DATE:20261224", "DTEND;VALUE=DATE:20270103"]));
    expect(timed).toEqual(expect.arrayContaining(["DTSTART;TZID=Asia/Kolkata:20261210T070000", "DTEND;TZID=Asia/Kolkata:20261212T180000"]));
  });

  test("private events show only as Busy, with nothing else, even with places and notes turned on", () => {
    const secret: SavedEvent = { id: "p", title: "Surprise party shopping", date: "2026-12-03", time: "10:00", who: ["Asha"], place: "Mall", note: "Get the cake", private: true };
    const [lines] = eventsIn(buildCalendar([secret], { ...opts, places: true, notes: true }));
    expect(lines).toContain("SUMMARY:Busy");
    expect(lines).toContain("CLASS:PRIVATE");
    expect(lines.join("\n")).not.toMatch(/Surprise|Asha|Mall|cake/);
  });

  test("places, and notes with class links, each appear only when turned on", () => {
    const swim: SavedEvent = { id: "s", title: "Swim class", date: "2026-12-01", time: "17:00", place: "12 Park Road", note: "Bring goggles", link: "https://meet.example.com/x" };
    const off = buildCalendar([swim], opts);
    expect(off).not.toMatch(/Park Road|goggles|meet\.example/);
    const [placesOnly] = eventsIn(buildCalendar([swim], { ...opts, places: true }));
    expect(placesOnly).toContain("LOCATION:12 Park Road");
    expect(placesOnly.join("\n")).not.toMatch(/goggles|meet\.example/);
    const [notesOnly] = eventsIn(buildCalendar([swim], { ...opts, notes: true }));
    expect(notesOnly.join("\n")).not.toContain("Park Road");
    expect(notesOnly).toEqual(expect.arrayContaining([
      "DESCRIPTION:Bring goggles\\nhttps://meet.example.com/x", "URL:https://meet.example.com/x",
    ]));
  });

  test("keeps the last three months and the next year; repeating events always", () => {
    expect(inWindow({ id: "a", title: "x", date: "2026-08-01" }, NOW)).toBe(false);
    expect(inWindow({ id: "a", title: "x", date: "2026-09-15" }, NOW)).toBe(true);
    expect(inWindow({ id: "a", title: "x", date: "2026-08-01", end_date: "2026-09-15" }, NOW)).toBe(true);
    expect(inWindow({ id: "a", title: "x", date: "2028-01-01" }, NOW)).toBe(false);
    expect(inWindow({ id: "a", title: "x", date: "2020-01-01", repeat: "weekly" }, NOW)).toBe(true);
    expect(inWindow({ id: "a", title: "x", date: "2016-02-29", kind: "birthday" }, NOW)).toBe(true);
  });

  test("text is escaped and long lines are folded without breaking letters", () => {
    expect(escapeText("Pack: hat, shoes; lunch\nBack\\home")).toBe("Pack: hat\\, shoes\\; lunch\\nBack\\\\home");
    const long = "SUMMARY:" + "दीवाली ".repeat(30);
    const folded = fold(long);
    for (const piece of folded.split("\r\n")) expect(Buffer.byteLength(piece)).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(long);
  });

  test("time zones with clock changes get their rules", () => {
    const london = timeZoneLines("Europe/London", NOW).join("\n");
    expect(london).toContain("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU");
    expect(london).toContain("RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU");
    expect(london).toContain("TZOFFSETTO:+0100");
    const newYork = timeZoneLines("America/New_York", NOW).join("\n");
    expect(newYork).toContain("BYMONTH=3;BYDAY=2SU");
    expect(newYork).toContain("BYMONTH=11;BYDAY=1SU");
  });

  test("without a family time zone, times are shown as they are on each phone", () => {
    const ics = buildCalendar([{ id: "e", title: "Dentist", date: "2026-12-01", time: "09:00" }], { ...opts, tz: undefined });
    expect(ics).not.toContain("VTIMEZONE");
    expect(ics).toContain("DTSTART:20261201T090000");
  });

  test("a damaged event is left out, and never breaks the whole calendar", () => {
    const ics = buildCalendar([
      null,
      "nonsense",
      { id: "nt", date: "2026-12-01" }, // no title: shown as "Event"
      { id: "ws", title: "Park", date: "2026-12-02", who: "Aarav, Mira" }, // who written as text
      { id: "bd", title: "Bad day", date: "2026-13-45" },
      { id: "a\r\nX-EVIL:1", title: "Sneaky", date: "2026-12-03" },
      { id: "ok", title: "Sports day", date: "2026-12-05" },
    ], opts);
    expect(ics).not.toMatch(/Bad day|Sneaky|X-EVIL/);
    expect(ics).toContain("SUMMARY:Event");
    expect(ics).toContain("SUMMARY:Aarav\\, Mira · Park");
    expect(ics).toContain("SUMMARY:Sports day");
    expect(eventsIn(ics)).toHaveLength(3);
    expect(tidyEvent({ id: "x", title: "y", date: "2026-02-30" })).toBeNull();
    expect(tidyEvent({ id: "x", title: "y", date: "2026-12-01", private: "yes" })?.private).toBe(true);
  });

  test("end times always come after the start", () => {
    const ends = (e: Partial<SavedEvent>) => {
      const [lines] = eventsIn(buildCalendar([{ id: "e", title: "x", date: "2026-12-10", ...e }], opts));
      return [lines.find((l) => l.startsWith("DTSTART")), lines.find((l) => l.startsWith("DTEND"))];
    };
    // An end day the same as the start day is no end day; an end time before the start, the next morning.
    expect(ends({ time: "10:00", end_time: "09:00", end_date: "2026-12-10" })).toEqual([
      "DTSTART;TZID=Asia/Kolkata:20261210T100000", "DTEND;TZID=Asia/Kolkata:20261211T090000",
    ]);
    expect(ends({ time: "10:00", end_date: "2026-12-10" })[1]).toBe("DTEND;TZID=Asia/Kolkata:20261210T110000");
    // Overnight: 22:00 to 01:00.
    expect(ends({ time: "22:00", end_time: "01:00" })[1]).toBe("DTEND;TZID=Asia/Kolkata:20261211T010000");
    // Late start with no end: an hour, past midnight.
    expect(ends({ time: "23:30" })[1]).toBe("DTEND;TZID=Asia/Kolkata:20261211T003000");
    expect(ends({ time: "23:59" })[1]).toBe("DTEND;TZID=Asia/Kolkata:20261211T005900");
    // Same start and end: an hour.
    expect(ends({ time: "10:00", end_time: "10:00" })[1]).toBe("DTEND;TZID=Asia/Kolkata:20261210T110000");
    // Over several days with no end time: to the end of the last day.
    expect(ends({ time: "07:00", end_date: "2026-12-12" })[1]).toBe("DTEND;TZID=Asia/Kolkata:20261213T000000");
    // All day, end day the same as the start: one day.
    expect(ends({ end_date: "2026-12-10" })[1]).toBe("DTEND;VALUE=DATE:20261211");
  });

  test("a weekly class or a birthday with an end day still happens on one day each time", () => {
    const [weekly, birthday] = eventsIn(buildCalendar([
      { id: "w", title: "Swim class", date: "2026-01-05", end_date: "2026-06-30", time: "17:00", end_time: "18:00", repeat: "weekly" },
      { id: "b", title: "Mira's birthday", date: "2018-12-10", end_date: "2018-12-12", kind: "birthday" },
    ], opts));
    expect(weekly).toContain("DTEND;TZID=Asia/Kolkata:20260105T180000");
    expect(birthday).toContain("DTEND;VALUE=DATE:20181211");
  });

  test("who an event is for is only left out when the title names them as a whole word", () => {
    expect(titleFor({ id: "a", title: "Dental appointment", date: "2026-12-01", who: ["Al"] })).toBe("Al · Dental appointment");
    expect(titleFor({ id: "a", title: "Anniversary dinner", date: "2026-12-01", who: ["Ann"] })).toBe("Ann · Anniversary dinner");
    expect(titleFor({ id: "a", title: "Rajasthan trip", date: "2026-12-01", who: ["Raj"] })).toBe("Raj · Rajasthan trip");
    expect(titleFor({ id: "a", title: "Pick up Raj", date: "2026-12-01", who: ["raj"] })).toBe("Pick up Raj");
    expect(titleFor({ id: "a", title: "आरव का जन्मदिन", date: "2026-12-01", who: ["आरव"] })).toBe("आरव का जन्मदिन");
  });

  test("odd characters can't break the file, and class links are written safely", () => {
    expect(escapeText("a\rb\u0000c\u2028d")).toBe("a\\nb c d");
    const [lines] = eventsIn(buildCalendar([
      { id: "u", title: "Class", date: "2026-12-01", link: "https://meet.example.com/my class" },
      { id: "v", title: "Bad", date: "2026-12-01", link: "javascript:alert(1)" },
    ], { ...opts, notes: true }));
    expect(lines).toContain("URL:https://meet.example.com/my%20class");
    expect(buildCalendar([{ id: "v", title: "Bad", date: "2026-12-01", link: "javascript:alert(1)" }], { ...opts, notes: true })).not.toContain("javascript");
  });

  test("yearly clock-change rules start on a day that matches the rule, in every year", () => {
    for (const year of [2026, 2027, 2028]) {
      const ny = timeZoneLines("America/New_York", new Date(`${year}-06-01T00:00:00Z`)).join("\n");
      // The second Sunday of March 1970 was the 8th; the first Sunday of November the 1st.
      expect(ny).toContain("DTSTART:19700308T020000\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU");
      expect(ny).toContain("DTSTART:19701101T020000\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU");
    }
    const sydney = timeZoneLines("Australia/Sydney", NOW).join("\n");
    expect(sydney).toContain("BYMONTH=4;BYDAY=1SU");
    expect(sydney).toContain("BYMONTH=10;BYDAY=1SU");
  });

  test("zones whose clock changes move around from year to year get each change written out", () => {
    const casablanca = timeZoneLines("Africa/Casablanca", NOW);
    expect(casablanca.some((l) => l.startsWith("RDATE:"))).toBe(true);
    expect(casablanca.some((l) => l.startsWith("RRULE"))).toBe(false);
    // A zone with no clock changes: one offset.
    expect(timeZoneLines("Asia/Kolkata", NOW).filter((l) => l.startsWith("TZOFFSETTO"))).toEqual(["TZOFFSETTO:+0530"]);
  });

  test("the calendar is named after the family once", () => {
    expect(calendarName("Sharma")).toBe("Sharma Family");
    expect(calendarName("The Sharma Family")).toBe("The Sharma Family");
    expect(calendarName("  ")).toBe("Family");
  });

  test("addresses at home or on a private network are known not to reach phones' calendar apps", () => {
    for (const url of ["http://localhost:3000", "http://192.168.1.5:3000", "http://10.0.0.2", "http://172.20.1.1", "http://familybuddy.local", "http://buddy", "http://100.101.1.2"]) {
      expect(reachableFromInternet(url)).toBe(false);
    }
    expect(reachableFromInternet("https://familybuddy-production.up.railway.app")).toBe(true);
    expect(reachableFromInternet("https://buddy.example.com")).toBe(true);
  });

  test("calendar apps are told apart by how they introduce themselves", () => {
    expect(appName("Google-Calendar-Importer")).toBe("Google Calendar");
    expect(appName("iOS/18.1 (22B83) dataaccessd/1.0")).toBe("Apple Calendar");
    expect(appName("macOS/15.1 (24B83) CalendarAgent/1000")).toBe("Apple Calendar");
    expect(appName("Microsoft Office/16.0 (Windows NT 10.0; Microsoft Outlook 16.0)")).toBe("Outlook");
    expect(appName("Mozilla/5.0 (X11; Linux x86_64) Chrome/130")).toBe("a web browser");
    // A browser on an iPhone or a Mac is a browser, not Apple Calendar.
    expect(appName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1")).toBe("a web browser");
    expect(appName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130")).toBe("a web browser");
    expect(appName("")).toBe("another calendar app");
  });
});

describe("the links", () => {
  let bot: FakeBot;
  let server: Server;
  let sent: { endpoint: string; note: any }[];
  let clock: Date;

  beforeEach(async () => {
    bot = await startFakeBot();
    sent = [];
    clock = new Date(2026, 10, 29, 12, 0);
    server = await createServer(testConfig(bot.url), {
      wipe: true,
      now: () => clock,
      sendPush: async (device: Device, payload: string) => void sent.push({ endpoint: device.endpoint, note: JSON.parse(payload) }),
    });
  });
  afterEach(async () => {
    await server.close();
    await bot.close().catch(() => {});
  });

  /** A calendar app (or anyone) asking for a link, from an address. */
  const fetchFeed = async (url: string, agent = "Google-Calendar-Importer", address = "66.249.1.1") => {
    const res = await server.app.request(new URL(url).pathname, { headers: { "user-agent": agent, "x-forwarded-for": address } });
    return { status: res.status, headers: res.headers, text: await res.text() };
  };

  async function family() {
    const admin = await signInAdmin(server);
    const asha = await joinAs(server, admin, "asha", "Asha");
    const ashaId = (await asha.call("GET", "/api/me")).body.id;
    return { admin, asha, ashaId };
  }

  test("a grown-up gets their own link, and phones read the family calendar from it", async () => {
    const { asha } = await family();
    await asha.call("PUT", "/api/family-name", { name: "Sharma" });
    bot.events.push(
      { id: "e1", title: "Swim class", date: "2026-11-30", time: "17:00", who: ["Aarav"], repeat: "weekly", place: "12 Park Road" },
      { id: "e2", title: "Surprise for Asha", date: "2026-12-02", time: "18:00", private: true },
    );
    expect((await asha.call("GET", "/api/calendar-link")).body).toMatchObject({ link: null, reachable: false, places: false, notes: false });
    const made = await asha.call("POST", "/api/calendar-link");
    expect(made.status).toBe(201);
    const { url, webcal, google } = made.body.link;
    expect(url).toMatch(/^http:\/\/localhost:3000\/cal\/[A-Za-z0-9_-]{43}\.ics$/);
    expect(webcal).toBe(url.replace("http://", "webcal://"));
    expect(google).toBe("https://calendar.google.com/calendar/r?cid=" + encodeURIComponent(url));
    expect((await asha.call("GET", "/api/calendar-link")).body.link.url).toBe(url);

    const feed = await fetchFeed(url);
    expect(feed.status).toBe(200);
    expect(feed.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(feed.headers.get("cache-control")).toBe("private, no-store");
    expect(feed.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(feed.text).toContain("X-WR-CALNAME:Sharma Family");
    expect(feed.text).toContain("SUMMARY:Aarav · Swim class");
    expect(feed.text).toContain("SUMMARY:Busy");
    expect(feed.text).not.toMatch(/Surprise|Park Road/);
    // The screen shows which app checked it and when.
    expect((await asha.call("GET", "/api/calendar-link")).body.link).toMatchObject({ lastApp: "Google Calendar", lastUsedAt: expect.any(String) });
  });

  test("without a family name the calendar is just called Family", async () => {
    const { asha } = await family();
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    expect((await fetchFeed(url)).text).toContain("X-WR-CALNAME:Family\r\n");
  });

  test("the calendar follows the family's time zone, from the admin's device", async () => {
    const { admin, asha } = await family();
    await admin.call("POST", "/api/notifications/timezone", { tz: "Asia/Kolkata" });
    bot.events.push({ id: "e1", title: "Dentist", date: "2026-12-01", time: "09:00" });
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    expect((await fetchFeed(url)).text).toContain("DTSTART;TZID=Asia/Kolkata:20261201T090000");
  });

  test("the admin chooses whether everyone's phones show places, and notes, separately", async () => {
    const { admin, asha } = await family();
    bot.events.push({ id: "e1", title: "Swim class", date: "2026-12-01", time: "17:00", place: "12 Park Road", note: "Bring goggles" });
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    expect((await fetchFeed(url)).text).not.toMatch(/Park Road|goggles/);
    expect((await asha.call("PUT", "/api/calendar-feed", { places: true })).status).toBe(403);
    expect((await admin.call("PUT", "/api/calendar-feed", { places: true })).body).toEqual({ places: true, notes: false });
    expect((await asha.call("GET", "/api/calendar-feed")).body).toEqual({ places: true, notes: false });
    expect((await asha.call("GET", "/api/calendar-link")).body).toMatchObject({ places: true, notes: false });
    const withPlaces = (await fetchFeed(url)).text;
    expect(withPlaces).toContain("LOCATION:12 Park Road");
    expect(withPlaces).not.toContain("goggles");
    // One switch at a time: turning notes on leaves places as they are.
    expect((await admin.call("PUT", "/api/calendar-feed", { notes: true })).body).toEqual({ places: true, notes: true });
    expect((await fetchFeed(url)).text).toContain("DESCRIPTION:Bring goggles");
    expect((await admin.call("PUT", "/api/calendar-feed", { places: false })).body).toEqual({ places: false, notes: true });
    expect((await fetchFeed(url)).text).not.toContain("Park Road");
  });

  test("the older single setting still means both places and notes", async () => {
    const { asha } = await family();
    await server.pool.query(`INSERT INTO settings (key, value) VALUES ('calendar_feed', '{"details": true}')`);
    expect((await asha.call("GET", "/api/calendar-feed")).body).toEqual({ places: true, notes: true });
  });

  test("replacing a link stops the old one at once; the phone is told it's gone", async () => {
    const { asha } = await family();
    const first = (await asha.call("POST", "/api/calendar-link")).body.link.url;
    const second = (await asha.call("POST", "/api/calendar-link")).body.link.url;
    expect(second).not.toBe(first);
    expect((await fetchFeed(first)).status).toBe(410);
    expect((await fetchFeed(second)).status).toBe(200);
    await asha.call("POST", "/api/calendar-link/remove");
    expect((await fetchFeed(second)).status).toBe(410);
    expect((await asha.call("GET", "/api/calendar-link")).body.link).toBeNull();
  });

  test("the admin sees everyone's links and can cancel one without touching the others", async () => {
    const { admin, asha, ashaId } = await family();
    const ashas = (await asha.call("POST", "/api/calendar-link")).body.link.url;
    const admins = (await admin.call("POST", "/api/calendar-link")).body.link.url;
    await fetchFeed(ashas, "iOS/18.1 (22B83) dataaccessd/1.0");
    expect((await asha.call("GET", "/api/calendar-links")).status).toBe(403);
    const list = (await admin.call("GET", "/api/calendar-links")).body;
    expect(list).toHaveLength(2);
    expect(list.find((l: any) => l.userId === ashaId)).toMatchObject({ name: "Asha", lastApp: "Apple Calendar", apps: ["Apple Calendar"] });
    // The links themselves are never listed for the admin.
    expect(JSON.stringify(list)).not.toContain("/cal/");
    expect((await admin.call("POST", `/api/calendar-links/${ashaId}/remove`)).status).toBe(200);
    expect((await admin.call("POST", `/api/calendar-links/${ashaId}/remove`)).status).toBe(404);
    expect((await fetchFeed(ashas)).status).toBe(410);
    expect((await fetchFeed(admins)).status).toBe(200);
  });

  test("only grown-ups who are signed in can get a link", async () => {
    const stranger = client(server);
    expect((await stranger.call("GET", "/api/calendar-link")).status).toBe(401);
    expect((await stranger.call("POST", "/api/calendar-link")).status).toBe(401);
  });

  test("an address that keeps trying wrong links is turned away, but real links always work", async () => {
    const { asha } = await family();
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    const made = (n: number) => `http://x/cal/${String(n).padStart(43, "A")}.ics`;
    for (let i = 0; i < 20; i++) expect((await fetchFeed(made(i), "curl", "203.0.113.9")).status).toBe(404);
    expect((await fetchFeed(made(99), "curl", "203.0.113.9")).status).toBe(429);
    // The guesser's address, or one they pretend to be (Google's, say), still gets real calendars.
    expect((await fetchFeed(url, "curl", "203.0.113.9")).status).toBe(200);
    expect((await fetchFeed(url, "Google-Calendar-Importer", "203.0.113.9")).status).toBe(200);
  });

  test("guessing from made-up addresses is capped overall, and never blocks a real link", async () => {
    const { asha } = await family();
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    const made = (n: number) => `http://x/cal/${String(n).padStart(43, "B")}.ics`;
    const statuses: number[] = [];
    for (let i = 0; i < 210; i++) statuses.push((await fetchFeed(made(i), "curl", `198.51.${Math.floor(i / 250)}.${i % 250}`)).status);
    expect(statuses.slice(0, 200).every((s) => s === 404)).toBe(true);
    expect(statuses.slice(200).every((s) => s === 429)).toBe(true);
    expect((await fetchFeed(url)).status).toBe(200);
  });

  test("with no address at all (a home setup with no proxy), wrong links can't block the family's", async () => {
    const { asha } = await family();
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    const bare = async (path: string) => (await server.app.request(new URL(path).pathname)).status;
    for (let i = 0; i < 30; i++) await bare(`http://x/cal/${String(i).padStart(43, "C")}.ics`);
    expect(await bare(url)).toBe(200);
  });

  test("only the address the nearest proxy saw counts, not ones a guesser writes in front", async () => {
    const { asha } = await family();
    await asha.call("POST", "/api/calendar-link");
    const made = (n: number) => `http://x/cal/${String(n).padStart(43, "D")}.ics`;
    // Twenty tries, each claiming a different first address, all really from 203.0.113.50.
    for (let i = 0; i < 20; i++) await fetchFeed(made(i), "curl", `10.0.0.${i}, 203.0.113.50`);
    expect((await fetchFeed(made(50), "curl", "10.9.9.9, 203.0.113.50")).status).toBe(429);
  });

  test("a cancelled link that phones keep asking for doesn't count as guessing", async () => {
    const { asha } = await family();
    const old = (await asha.call("POST", "/api/calendar-link")).body.link.url;
    const fresh = (await asha.call("POST", "/api/calendar-link")).body.link.url;
    for (let i = 0; i < 30; i++) expect((await fetchFeed(old)).status).toBe(410);
    expect((await fetchFeed(fresh)).status).toBe(200);
  });

  test("when Buddy is down, phones are told to try again later", async () => {
    const { asha } = await family();
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    await bot.close();
    const feed = await fetchFeed(url);
    expect(feed.status).toBe(503);
    expect(feed.headers.get("retry-after")).toBe("300");
  });

  test("the admin and the owner get a note when a link is used by a new calendar app", async () => {
    const { admin, asha } = await family();
    await admin.call("POST", "/api/notifications/devices", { endpoint: "https://push.example.com/admin", keys: { p256dh: "BKey-a", auth: "autha" } });
    await asha.call("POST", "/api/notifications/devices", { endpoint: "https://push.example.com/asha", keys: { p256dh: "BKey-b", auth: "authb" } });
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    await fetchFeed(url, "Google-Calendar-Importer");
    await fetchFeed(url, "Google-Calendar-Importer");
    expect(sent).toEqual([]);
    await fetchFeed(url, "Microsoft Outlook 16.0");
    const notes = Object.fromEntries(sent.map((s) => [s.endpoint.split("/").pop(), s.note.body]));
    expect(notes.admin).toContain("Asha's phone-calendar link was just used by Outlook for the first time");
    expect(notes.asha).toContain("Your phone-calendar link was just used by Outlook for the first time");
    // Seen before: no more notes.
    sent.length = 0;
    await fetchFeed(url, "Microsoft Outlook 16.0");
    expect(sent).toEqual([]);
  });

  test("a link checked far more often than a calendar app would brings one note a day", async () => {
    const { admin, asha } = await family();
    await admin.call("POST", "/api/notifications/devices", { endpoint: "https://push.example.com/admin", keys: { p256dh: "BKey-a", auth: "autha" } });
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    for (let i = 0; i <= BUSY_PER_HOUR + 5; i++) await fetchFeed(url);
    const warnings = sent.filter((s) => s.note.body.includes("far more often"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0].note.body).toContain("Asha's phone-calendar link");
  });
  test("links handed out on a real (https) address use https, so the link is never sent in the clear", async () => {
    await server.close();
    server = await createServer({ ...testConfig(bot.url), publicUrl: "https://buddy.example.com" }, { wipe: true, now: () => clock });
    const { asha } = await family();
    const info = (await asha.call("POST", "/api/calendar-link")).body;
    expect(info.reachable).toBe(true);
    expect(info.link.url).toMatch(/^https:\/\/buddy\.example\.com\/cal\//);
    expect(info.link.webcal).toBe(info.link.url.replace("https://", "webcals://"));
    expect(info.link.google).toBe("https://calendar.google.com/calendar/r?cid=" + encodeURIComponent(info.link.url));
  });

  test("two taps on Replace at once both work, and leave exactly one link", async () => {
    const { asha, ashaId } = await family();
    const first = (await asha.call("POST", "/api/calendar-link")).body.link.url;
    const taps = await Promise.all([asha.call("POST", "/api/calendar-link"), asha.call("POST", "/api/calendar-link"), asha.call("POST", "/api/calendar-link")]);
    expect(taps.map((t) => t.status)).toEqual([201, 201, 201]);
    const { rows } = await server.pool.query(`SELECT token FROM calendar_links WHERE user_id = $1`, [ashaId]);
    expect(rows).toHaveLength(1);
    expect((await fetchFeed(first)).status).toBe(410);
    const current = (await asha.call("GET", "/api/calendar-link")).body.link.url;
    expect((await fetchFeed(current)).status).toBe(200);
  });

  test("with TZ=UTC and no time zone from the admin's phone yet, times are left as they are, not stamped UTC", async () => {
    const before = process.env.TZ;
    process.env.TZ = "UTC";
    try {
      const { asha } = await family();
      bot.events.push({ id: "e1", title: "Dentist", date: "2026-12-05", time: "17:00" });
      const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
      const text = (await fetchFeed(url)).text;
      expect(text).toContain("DTSTART:20261205T170000");
      expect(text).not.toContain("TZID=UTC");
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  test("a damaged event from Buddy is left out and the rest of the calendar still arrives", async () => {
    const { asha } = await family();
    bot.events.push({ id: "e1", date: "2026-12-05" }, null, { id: "e2", title: "Sports day", date: "2026-13-45" }, { id: "e3", title: "Park", date: "2026-12-06", who: "Aarav" });
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    const feed = await fetchFeed(url);
    expect(feed.status).toBe(200);
    expect(feed.text).toContain("SUMMARY:Aarav · Park");
    expect(feed.text).toContain("SUMMARY:Event");
  });

  test("a family named 'The Sharma Family' isn't called 'The Sharma Family Family'", async () => {
    const { asha } = await family();
    await asha.call("PUT", "/api/family-name", { name: "The Sharma Family" });
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    expect((await fetchFeed(url)).text).toContain("X-WR-CALNAME:The Sharma Family\r\n");
  });

  test("a kid on the family iPad can't get a link, and grown-ups who aren't the admin can't see or change others'", async () => {
    const { admin, asha } = await family();
    bot.people.push({ id: "p1", name: "Aarav", kind: "kid", class_name: "3B", colour: "#2F6DB5" });
    const ipad = await signInAdmin(server);
    expect((await ipad.call("POST", "/api/device")).status).toBe(200);
    expect((await ipad.call("POST", "/api/device/kid", { id: "p1" })).status).toBe(200);
    for (const [method, path] of [["GET", "/api/calendar-link"], ["POST", "/api/calendar-link"], ["POST", "/api/calendar-link/remove"], ["GET", "/api/calendar-feed"]] as const) {
      expect((await ipad.call(method, path)).status).toBe(401);
    }
    const adminId = (await admin.call("GET", "/api/me")).body.id;
    await admin.call("POST", "/api/calendar-link");
    expect((await asha.call("GET", "/api/calendar-links")).status).toBe(403);
    expect((await asha.call("POST", `/api/calendar-links/${adminId}/remove`)).status).toBe(403);
    expect((await asha.call("PUT", "/api/calendar-feed", { places: true })).status).toBe(403);
    expect((await admin.call("GET", "/api/calendar-link")).body.link).not.toBeNull();
  });

  test("two switch taps at once each keep the other's change", async () => {
    const { admin } = await family();
    await Promise.all([admin.call("PUT", "/api/calendar-feed", { places: true }), admin.call("PUT", "/api/calendar-feed", { notes: true })]);
    expect((await admin.call("GET", "/api/calendar-feed")).body).toEqual({ places: true, notes: true });
  });

  test("checks arriving together are all counted", async () => {
    const { asha, ashaId } = await family();
    const { url } = (await asha.call("POST", "/api/calendar-link")).body.link;
    await Promise.all(Array.from({ length: 10 }, () => fetchFeed(url)));
    const { rows } = await server.pool.query(`SELECT hour_count FROM calendar_links WHERE user_id = $1`, [ashaId]);
    expect(rows[0].hour_count).toBe(10);
  });
});
