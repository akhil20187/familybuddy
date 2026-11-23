// The family iPad: a grown-up turns it on once; then kids tap their photo to get into their own
// space (chats with Buddy, their timetable, groceries), and nothing grown-ups-only.
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { client, freshServer, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

let bot: FakeBot;
let server: Server;
beforeEach(async () => {
  bot = await startFakeBot();
  server = await freshServer(bot);
  bot.people.push(
    { id: "p1", name: "Aarav", kind: "kid", class_name: "3B", colour: "#2F6DB5" },
    { id: "p2", name: "Aarvi", kind: "kid", class_name: "5A", colour: "#8A4FB0" },
    { id: "p3", name: "Dadi", kind: "grown-up", class_name: "", colour: "#1E6B3C" },
  );
});
afterEach(async () => {
  await server.close();
  await bot.close().catch(() => {});
});

/** An iPad a grown-up has made the family iPad. */
async function familyIpad() {
  const ipad = await signInAdmin(server);
  const res = await ipad.call("POST", "/api/device");
  expect(res.status).toBe(200);
  return ipad;
}

test("making the family iPad signs the grown-up out there, and it then shows the kids to pick from", async () => {
  const ipad = await familyIpad();
  expect((await ipad.call("GET", "/api/me")).status).toBe(401);
  expect((await ipad.call("GET", "/api/device")).body).toEqual({ familyIpad: true, kid: null });
  const kids = (await ipad.call("GET", "/api/device/kids")).body;
  expect(kids.map((k: any) => k.name)).toEqual(["Aarav", "Aarvi"]);
});

test("an ordinary browser can't list or pick kids", async () => {
  const stranger = client(server);
  expect((await stranger.call("GET", "/api/device")).body).toEqual({ familyIpad: false, kid: null });
  expect((await stranger.call("GET", "/api/device/kids")).status).toBe(401);
  expect((await stranger.call("POST", "/api/device/kid", { id: "p1" })).status).toBe(401);
});

test("a kid taps their photo, chats with Buddy as themselves, and Buddy is told it's a kid", async () => {
  const ipad = await familyIpad();
  const pick = await ipad.call("POST", "/api/device/kid", { id: "p1" });
  expect(pick.status).toBe(200);
  expect((await ipad.call("GET", "/api/device")).body.kid).toMatchObject({ id: "p1", name: "Aarav", class_name: "3B" });
  const chat = (await ipad.call("POST", "/api/chats")).body;
  const sent = await ipad.call("POST", `/api/chats/${chat.id}/messages`, { text: "when is my science project due?" });
  expect(sent.status).toBe(201);
  expect(bot.received[0]).toMatchObject({ chat_id: "app:kid:p1", name: "Aarav", kid: true });
  expect((await ipad.call("GET", "/api/chats")).body).toHaveLength(1);
});

test("only kids can be picked, not grown-ups or made-up ids", async () => {
  const ipad = await familyIpad();
  expect((await ipad.call("POST", "/api/device/kid", { id: "p3" })).status).toBe(404);
  expect((await ipad.call("POST", "/api/device/kid", { id: "nope" })).status).toBe(404);
});

test("switching kids hands the iPad over: each sees only their own chats", async () => {
  const ipad = await familyIpad();
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  const aaravChat = (await ipad.call("POST", "/api/chats")).body;
  await ipad.call("POST", `/api/chats/${aaravChat.id}/messages`, { text: "hi" });
  await ipad.call("POST", "/api/device/kid", { id: "p2" });
  expect((await ipad.call("GET", "/api/device")).body.kid.name).toBe("Aarvi");
  expect((await ipad.call("GET", "/api/chats")).body).toEqual([]);
  expect((await ipad.call("GET", `/api/chats/${aaravChat.id}/messages`)).status).toBe(404);
  await ipad.call("POST", "/api/device/leave-kid");
  expect((await ipad.call("GET", "/api/device")).body).toEqual({ familyIpad: true, kid: null });
  expect((await ipad.call("GET", "/api/chats")).status).toBe(401);
});

test("a kid can't reach grown-up things", async () => {
  const ipad = await familyIpad();
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  for (const path of ["/api/me", "/api/family", "/api/papers", "/api/ai", "/api/invites", "/api/lists", "/api/notes", "/api/people"]) {
    expect([path, (await ipad.call("GET", path)).status]).toEqual([path, 401]);
  }
  expect((await ipad.call("GET", "/api/lists/bills")).status).toBe(403);
  expect((await ipad.call("POST", "/api/device")).status).toBe(401);
});

test("a kid sees their own timetable and the groceries, and can add to the groceries", async () => {
  bot.timetables["aarav"] = { mon: [{ start: "08:00", end: "08:20", name: "Assembly", kind: "other" }] };
  bot.lists["groceries"] = [];
  const ipad = await familyIpad();
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  expect((await ipad.call("GET", "/api/timetable/Aarav")).status).toBe(200);
  expect((await ipad.call("GET", "/api/timetable/Aarvi")).status).toBe(403);
  expect((await ipad.call("GET", "/api/lists/groceries")).status).toBe(200);
  expect((await ipad.call("POST", "/api/lists/groceries/items", { text: "cornflakes" })).status).toBe(201);
  expect(bot.lists["groceries"].map((i) => [i.name, i.by])).toEqual([["cornflakes", "Aarav"]]);
});

test("a kid sees every family event except ones kept from the kids", async () => {
  bot.events.push(
    { id: "e1", title: "Sports day", date: "2026-11-28", who: ["Aarav"] },
    { id: "e2", title: "Diwali party", date: "2026-11-28", who: [] },
    { id: "e3", title: "Dentist", date: "2026-11-28", who: ["Aarvi"] },
    { id: "e4", title: "Birthday surprise", date: "2026-11-28", who: [], private: true },
  );
  const ipad = await familyIpad();
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  const events = (await ipad.call("GET", "/api/calendar?from=2026-11-01&to=2026-11-30")).body;
  expect(events.map((e: any) => e.title).sort()).toEqual(["Dentist", "Diwali party", "Sports day"]);
});

test("a reminder Buddy sends a kid lands in that kid's chat", async () => {
  const ipad = await familyIpad();
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  const chat = (await ipad.call("POST", "/api/chats")).body;
  await ipad.call("POST", `/api/chats/${chat.id}/messages`, { text: "remind me" });
  bot.outbox.push({ id: 900, chat_id: "app:kid:p1", text: "Time to pack your bag!", at: "x" });
  await server.pollOutbox();
  const texts = (await ipad.call("GET", `/api/chats/${chat.id}/messages`)).body.map((m: any) => m.text);
  expect(texts).toContain("Time to pack your bag!");
});
