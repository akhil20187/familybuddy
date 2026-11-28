// Notifications: each grown-up turns them on per device, chooses what they hear about, and gets
// Buddy's replies, questions, reminders and family alerts there. Quiet hours hold things back.
import { afterEach, beforeEach, expect, test } from "vitest";
import { createServer, type Server } from "../src/app.js";
import { DeviceGone, quietUntil, type Device } from "../src/push.js";
import { client, joinAs, signInAdmin, startFakeBot, testConfig, type FakeBot } from "./helpers.js";

let bot: FakeBot;
let server: Server;
let sent: { endpoint: string; note: any }[];
let gone: Set<string>;
let clock: Date;

beforeEach(async () => {
  bot = await startFakeBot();
  sent = [];
  gone = new Set();
  clock = new Date(2026, 10, 28, 12, 0); // midday: outside the usual quiet hours
  server = await createServer(testConfig(bot.url), {
    wipe: true,
    now: () => clock,
    sendPush: async (device: Device, payload: string) => {
      if (gone.has(device.endpoint)) throw new DeviceGone();
      sent.push({ endpoint: device.endpoint, note: JSON.parse(payload) });
    },
  });
});
afterEach(async () => {
  await server.close();
  await bot.close().catch(() => {});
});

const device = (name: string) => ({ endpoint: `https://push.example.com/${name}`, keys: { p256dh: "BKey-" + name, auth: "auth" + name } });

async function family() {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const ashaId = (await asha.call("GET", "/api/me")).body.id;
  const adminId = (await admin.call("GET", "/api/me")).body.id;
  return { admin, asha, ashaId, adminId };
}

test("the screen gets the server's public key and default choices; the key stays the same", async () => {
  const { asha } = await family();
  const first = await asha.call("GET", "/api/notifications");
  expect(first.status).toBe(200);
  expect(first.body.key).toMatch(/^[A-Za-z0-9_-]{80,}$/);
  expect(first.body.prefs).toMatchObject({ chats: true, reminders: true, events: true, papers: true, lists: false, quiet: { from: "22:00", to: "07:00" } });
  expect(first.body.devices).toBe(0);
  expect((await asha.call("GET", "/api/notifications")).body.key).toBe(first.body.key);
  expect((await client(server).call("GET", "/api/notifications")).status).toBe(401);
});

test("a device is turned on, gets a test note, and can be turned off", async () => {
  const { asha } = await family();
  expect((await asha.call("POST", "/api/notifications/devices", device("phone"))).status).toBe(201);
  expect((await asha.call("POST", "/api/notifications/devices", { endpoint: "http://not-safe", keys: {} })).status).toBe(400);
  expect((await asha.call("GET", "/api/notifications")).body.devices).toBe(1);
  await asha.call("POST", "/api/notifications/test");
  expect(sent).toHaveLength(1);
  expect(sent[0].note).toMatchObject({ title: "Buddy", url: "/me" });
  await asha.call("POST", "/api/notifications/devices/remove", { endpoint: device("phone").endpoint });
  await asha.call("POST", "/api/notifications/test");
  expect(sent).toHaveLength(1);
});

test("a browser someone else used moves to whoever opens the app there now", async () => {
  const { admin, asha } = await family();
  await asha.call("POST", "/api/notifications/devices", device("shared"));
  // Asha's sign-in ran out; the admin signs in on the same browser and the app checks the device.
  await admin.call("POST", "/api/notifications/devices", device("shared"));
  await asha.call("POST", "/api/notifications/test");
  expect(sent).toEqual([]);
  await admin.call("POST", "/api/notifications/test");
  expect(sent.map((s) => s.endpoint)).toEqual([device("shared").endpoint]);
});

test("a late reply from Buddy tells only that person, and opens their chat", async () => {
  const { admin, asha, ashaId } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  await admin.call("POST", "/api/notifications/devices", device("admin"));
  const chat = (await asha.call("POST", "/api/chats")).body;
  bot.outbox.push({ id: 50, chat_id: `app:${ashaId}#${chat.id}`, text: "Here's the plan for Saturday", at: "x", kind: "reply" });
  await server.pollOutbox();
  await server.pollOutbox(); // collected once, told once
  expect(sent).toEqual([{ endpoint: device("asha").endpoint, note: { title: "Buddy", body: "Here's the plan for Saturday", url: `/chat/${chat.id}`, tag: `chat-${chat.id}` } }]);
});

test("a question from Buddy says so", async () => {
  const { asha, ashaId } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  const chat = (await asha.call("POST", "/api/chats")).body;
  bot.outbox.push({ id: 51, chat_id: `app:${ashaId}#${chat.id}`, text: "Shall I sign in?", at: "x", ask: "q1", choices: ["yes", "no"] });
  await server.pollOutbox();
  expect(sent[0].note.title).toBe("Buddy has a question");
});

test("a message for the whole family reaches every grown-up's chat once, and each is told", async () => {
  const { admin, asha } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  await admin.call("POST", "/api/notifications/devices", device("admin"));
  bot.outbox.push({ id: 60, chat_id: "app:*family", text: "Reminder from Asha: pay the electricity bill", at: "x", kind: "reminder" });
  await server.pollOutbox();
  await server.pollOutbox();
  expect(sent.map((s) => s.endpoint).sort()).toEqual([device("admin").endpoint, device("asha").endpoint]);
  for (const who of [asha, admin]) {
    const texts = (await who.call("GET", "/api/messages")).body.map((m: any) => m.text);
    expect(texts.filter((t: string) => t.includes("electricity"))).toHaveLength(1);
  }
});

test("a message for some people reaches only them", async () => {
  const { admin, asha, ashaId } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  await admin.call("POST", "/api/notifications/devices", device("admin"));
  bot.outbox.push({ id: 61, chat_id: `app:*to:${ashaId}`, text: "Gift ideas is due tomorrow", at: "x", kind: "summary" });
  await server.pollOutbox();
  expect(sent.map((s) => s.endpoint)).toEqual([device("asha").endpoint]);
  expect((await admin.call("GET", "/api/messages")).body).toEqual([]);
});

test("an event for a named grown-up reaches them; one for a kid reaches everyone", async () => {
  const { admin, asha } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  await admin.call("POST", "/api/notifications/devices", device("admin"));
  bot.outbox.push({ id: 62, chat_id: "app:*names:asha", text: "Tomorrow: Dentist at 10 am (Asha).", at: "x", kind: "event" });
  await server.pollOutbox();
  expect(sent.map((s) => s.endpoint)).toEqual([device("asha").endpoint]);
  expect(sent[0].note.title).toBe("Coming up");
  sent.length = 0;
  bot.outbox.push({ id: 63, chat_id: "app:*names:Asha,Aarav", text: "Tomorrow: Sports day (Asha, Aarav).", at: "x", kind: "event" });
  await server.pollOutbox();
  expect(sent.map((s) => s.endpoint).sort()).toEqual([device("admin").endpoint, device("asha").endpoint]);
});

test("a list note goes to the others who see the list, only as a notification, and opens the list", async () => {
  const { admin, asha, ashaId } = await family();
  for (const [who, name] of [[asha, "asha"], [admin, "admin"]] as const) {
    await who.call("POST", "/api/notifications/devices", device(name));
    await who.call("PUT", "/api/notifications/prefs", { lists: true });
  }
  bot.outbox.push({ id: 64, chat_id: `app:*family!${ashaId}`, text: "Asha added milk to Groceries.", at: "x", kind: "list", screen: "/lists/groceries" });
  await server.pollOutbox();
  expect(sent).toEqual([{ endpoint: device("admin").endpoint, note: { title: "Lists", body: "Asha added milk to Groceries.", url: "/lists/groceries", tag: "buddy-64" } }]);
  expect((await admin.call("GET", "/api/messages")).body).toEqual([]);
});

test("a notification never opens another website", async () => {
  const { asha, ashaId } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  bot.outbox.push({ id: 65, chat_id: `app:${ashaId}`, text: "hi", at: "x", kind: "reminder", screen: "//evil.example.com" });
  await server.pollOutbox();
  expect(sent[0].note.url).toMatch(/^\/chat\/\d+$/);
});

test("someone who turned a kind off isn't told, but the message still lands in the chat", async () => {
  const { asha, ashaId } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  const saved = await asha.call("PUT", "/api/notifications/prefs", { events: false, quiet: null, nonsense: true });
  expect(saved.body).toMatchObject({ events: false, chats: true, quiet: null });
  expect(saved.body.nonsense).toBeUndefined();
  bot.outbox.push({ id: 70, chat_id: `app:${ashaId}`, text: "Sports day tomorrow at 9", at: "x", kind: "event" });
  await server.pollOutbox();
  expect(sent).toEqual([]);
  expect((await asha.call("GET", "/api/messages")).body.at(-1).text).toBe("Sports day tomorrow at 9");
});

test("during quiet hours an alert waits for the morning, but a reminder at a chosen time doesn't", async () => {
  const { asha, ashaId } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  clock = new Date(2026, 10, 28, 23, 30);
  bot.outbox.push({ id: 80, chat_id: `app:${ashaId}`, text: "Ravi's birthday is on Monday", at: "x", kind: "birthday" });
  bot.outbox.push({ id: 81, chat_id: `app:${ashaId}`, text: "Reminder for Asha: take the cake out", at: "x", kind: "reminder" });
  await server.pollOutbox();
  expect(sent.map((s) => s.note.body)).toEqual(["Reminder for Asha: take the cake out"]);
  clock = new Date(2026, 10, 29, 6, 59);
  await server.pollOutbox();
  expect(sent).toHaveLength(1);
  clock = new Date(2026, 10, 29, 7, 0);
  await server.pollOutbox();
  expect(sent.map((s) => s.note.body)).toEqual(["Reminder for Asha: take the cake out", "Ravi's birthday is on Monday"]);
});

test("a family paper running out is mentioned 30 and 7 days before, once each, to every grown-up", async () => {
  const { admin, asha } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  await server.pool.query(
    `INSERT INTO papers (title, person, expires, filename, mime, data, added_by) VALUES ('passport', 'Asha', '2026-12-28', 'p.pdf', 'application/pdf', '\\x00', 'x')`,
  );
  clock = new Date(2026, 10, 28, 7, 0); // 30 days before, but before 8am
  await server.pollOutbox();
  expect(sent).toEqual([]);
  clock = new Date(2026, 10, 28, 9, 0);
  await server.pollOutbox();
  await server.pollOutbox();
  expect(sent.map((s) => s.note)).toEqual([
    { title: "Family papers", body: "📄 Asha's passport runs out in 30 days, on Monday 28 December 2026. Time to renew it.", url: "/lists/papers", tag: expect.stringMatching(/^paper-\d+-30$/) },
  ]);
  expect((await admin.call("GET", "/api/messages")).body.at(-1).text).toContain("passport runs out in 30 days");
  clock = new Date(2026, 11, 21, 8, 0);
  await server.pollOutbox();
  expect(sent.at(-1)!.note.body).toContain("in 7 days");
  expect(sent).toHaveLength(2);
});

test("a device the browser says is gone is forgotten", async () => {
  const { asha } = await family();
  await asha.call("POST", "/api/notifications/devices", device("old"));
  gone.add(device("old").endpoint);
  await asha.call("POST", "/api/notifications/test");
  expect((await asha.call("GET", "/api/notifications")).body.devices).toBe(0);
});

test("kids on the family iPad never get notifications", async () => {
  await server.notifier.notify("kid:1", { kind: "chats", title: "Buddy", body: "hi", url: "/", urgent: true });
  expect(sent).toEqual([]);
});

test("quiet hours follow each person's own time zone, from their device", async () => {
  const { admin, asha, ashaId } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  expect((await asha.call("POST", "/api/notifications/timezone", { tz: "Not/AZone" })).status).toBe(400);
  expect((await asha.call("POST", "/api/notifications/timezone", { tz: "Asia/Kolkata" })).status).toBe(200);
  expect((await asha.call("GET", "/api/notifications")).body.prefs.tz).toBe("Asia/Kolkata");
  // Saving choices on the screen keeps the time zone.
  await asha.call("PUT", "/api/notifications/prefs", { lists: true });
  expect((await asha.call("GET", "/api/notifications")).body.prefs.tz).toBe("Asia/Kolkata");
  // 17:00 UTC is 22:30 in India: quiet there, whatever the server's clock says.
  clock = new Date(Date.UTC(2026, 10, 28, 17, 0));
  bot.outbox.push({ id: 90, chat_id: `app:${ashaId}`, text: "Sports day tomorrow", at: "x", kind: "event" });
  await server.pollOutbox();
  expect(sent).toEqual([]);
  // Quiet hours end at 07:00 in India, which is 01:30 UTC.
  clock = new Date(Date.UTC(2026, 10, 29, 1, 29));
  await server.pollOutbox();
  expect(sent).toEqual([]);
  clock = new Date(Date.UTC(2026, 10, 29, 1, 30));
  await server.pollOutbox();
  expect(sent.map((s) => s.note.body)).toEqual(["Sports day tomorrow"]);
  void admin;
});

test("the admin's time zone is handed to Buddy as the family's clock", async () => {
  const { admin, asha } = await family();
  await asha.call("POST", "/api/notifications/timezone", { tz: "Europe/London" });
  await server.pollOutbox();
  expect(bot.clocks).toEqual(["Europe/London"]); // only Asha has told us so far
  await admin.call("POST", "/api/notifications/timezone", { tz: "Asia/Kolkata" });
  await server.pollOutbox();
  await server.pollOutbox();
  expect(bot.clocks).toEqual(["Europe/London", "Asia/Kolkata"]); // the admin's wins, sent once
});

test("something about to start comes even in quiet hours", async () => {
  const { asha, ashaId } = await family();
  await asha.call("POST", "/api/notifications/devices", device("asha"));
  clock = new Date(2026, 10, 28, 6, 0);
  bot.outbox.push({ id: 91, chat_id: `app:${ashaId}`, text: "In an hour: Flight at 7 am.", at: "x", kind: "soon" });
  bot.outbox.push({ id: 92, chat_id: `app:${ashaId}`, text: "Swimming starts at 6:10 am.", at: "x", kind: "class" });
  await server.pollOutbox();
  expect(sent.map((s) => s.note.title)).toEqual(["Starting soon", "Class starting"]);
});

test("quiet hours work across midnight and within a day", () => {
  const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m);
  expect(quietUntil({ from: "22:00", to: "07:00" }, at(23))?.getHours()).toBe(7);
  expect(quietUntil({ from: "22:00", to: "07:00" }, at(3))?.getDate()).toBe(1);
  expect(quietUntil({ from: "22:00", to: "07:00" }, at(12))).toBeNull();
  expect(quietUntil({ from: "13:00", to: "15:00" }, at(14))?.getHours()).toBe(15);
  expect(quietUntil(null, at(23))).toBeNull();
  // In a time zone: 23:00 UTC is 04:30 in India, inside 22:00 to 07:00, ending at 01:30 UTC.
  const end = quietUntil({ from: "22:00", to: "07:00" }, new Date(Date.UTC(2026, 0, 1, 23, 0)), "Asia/Kolkata");
  expect(end?.toISOString()).toBe("2026-01-02T01:30:00.000Z");
});
