// Checks for the Calendar tab: family people, events, and reading an uploaded school calendar.
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { client, freshServer, joinAs, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

let bot: FakeBot;
let server: Server;
beforeEach(async () => {
  bot = await startFakeBot();
  server = await freshServer(bot);
});
afterEach(async () => {
  await server.close();
  await bot.close().catch(() => {});
});

test("a child can be added to the family, and a clash is explained", async () => {
  const admin = await signInAdmin(server);
  const r = await admin.call("POST", "/api/people", { name: "Aarav", class_name: "3B" });
  expect(r.status).toBe(201);
  expect(r.body.person).toMatchObject({ name: "Aarav", class_name: "3B" });
  expect((await admin.call("GET", "/api/people")).body.map((p: any) => p.name)).toEqual(["Aarav"]);
  const again = await admin.call("POST", "/api/people", { name: "aarav" });
  expect(again.status).toBe(409);
  expect(again.body.error).toBe("Aarav is already in the family");
  const id = r.body.person.id;
  expect((await admin.call("POST", `/api/people/${id}/edit`, { class_name: "4A" })).status).toBe(200);
  expect((await admin.call("POST", `/api/people/${id}/remove`)).status).toBe(200);
});

test("events are added with who added them, listed by range, changed and removed", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const r = await asha.call("POST", "/api/calendar", { event: { title: "Sports day", date: "2026-11-28", who: ["Aarav"] } });
  expect(r.status).toBe(201);
  expect(r.body.event).toMatchObject({ added_by: "Asha", source: "app" });
  const got = await asha.call("GET", "/api/calendar?from=2026-11-01&to=2026-11-30");
  expect(got.body.map((e: any) => e.title)).toEqual(["Sports day"]);
  const bad = await asha.call("POST", "/api/calendar", { event: { title: "x", date: "soon" } });
  expect(bad.status).toBe(400);
  expect(bad.body.error).toBe("Date must be a date written YYYY-MM-DD");
  const id = r.body.event.id;
  expect((await asha.call("POST", `/api/calendar/${id}/edit`, { changes: { time: "08:00" } })).status).toBe(200);
  expect((await asha.call("POST", `/api/calendar/${id}/remove`)).status).toBe(200);
  expect((await asha.call("GET", "/api/calendar?from=2026-11-01&to=2026-11-30")).body).toEqual([]);
});

test("an uploaded school calendar comes back as events to review, and chosen ones are added", async () => {
  const admin = await signInAdmin(server);
  bot.readResult.push({ title: "Sports day", date: "2026-11-28", who: ["Aarav"] });
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }), "school.png");
  form.append("who", JSON.stringify(["Aarav"]));
  const res = await server.app.request("/api/calendar/read", {
    method: "POST",
    body: form,
    headers: { cookie: admin.cookie, origin: "http://localhost:8081", "x-forwarded-for": "10.5.5.5" },
  });
  expect(res.status).toBe(200);
  expect((await res.json()).events[0].title).toBe("Sports day");
  expect(bot.uploads[0]).toMatchObject({ kind: "image/png", filename: "school.png", who: ["Aarav"], data: "AQID" });
  expect(bot.events).toEqual([]); // nothing saved by reading
  const add = await admin.call("POST", "/api/calendar/add-many", { events: bot.readResult });
  expect(add.status).toBe(201);
  expect(bot.events.map((e: any) => [e.title, e.source])).toEqual([["Sports day", "upload"]]);
});

test("an unreadable file gets a plain message", async () => {
  const admin = await signInAdmin(server);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array([1])], { type: "application/msword" }), "x.doc");
  const res = await server.app.request("/api/calendar/read", {
    method: "POST", body: form, headers: { cookie: admin.cookie, origin: "http://localhost:8081" },
  });
  expect(res.status).toBe(422);
  expect((await res.json()).error).toContain("PDF or a photo");
});

test("calendar and people need sign-in", async () => {
  const c = client(server);
  expect((await c.call("GET", "/api/calendar?from=2026-11-01&to=2026-11-30")).status).toBe(401);
  expect((await c.call("POST", "/api/calendar", { event: {} })).status).toBe(401);
  expect((await c.call("GET", "/api/people")).status).toBe(401);
  expect((await c.call("POST", "/api/calendar/read")).status).toBe(401);
});

test("oversized requests are refused before they are read", async () => {
  const admin = await signInAdmin(server);
  const big = await admin.call("POST", "/api/calendar", { event: { title: "x".repeat(200_000), date: "2026-11-28" } });
  expect(big.status).toBe(413);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(11_000_000)], { type: "image/png" }), "huge.png");
  const res = await server.app.request("/api/calendar/read", {
    method: "POST", body: form, headers: { cookie: admin.cookie, origin: "http://localhost:8081" },
  });
  expect(res.status).toBe(413);
});

test("events remember whose chat gets the class alert", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const me = (await asha.call("GET", "/api/me")).body;
  await asha.call("POST", "/api/calendar", { event: { title: "Chess", date: "2026-11-25", time: "18:00", link: "https://meet.google.com/x" } });
  await asha.call("POST", "/api/calendar/add-many", { events: [{ title: "Drawing", date: "2026-11-26" }] });
  expect(bot.events.map((e: any) => e.added_by_chat)).toEqual([`app:${me.id}`, `app:${me.id}`]);
});

test("a child's timetable can be read from an upload, saved and shown", async () => {
  const admin = await signInAdmin(server);
  expect((await admin.call("GET", "/api/timetable/Aarav")).body.week.mon).toEqual([]);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array([1, 2])], { type: "image/png" }), "tt.png");
  const res = await server.app.request("/api/timetable/read", { method: "POST", body: form, headers: { cookie: admin.cookie, origin: "http://localhost:8081" } });
  expect(res.status).toBe(200);
  const { week } = await res.json();
  expect(week.mon[0].name).toBe("Maths");
  expect((await admin.call("POST", "/api/timetable/Aarav", { week, source: "Tatva 4A.pdf" })).status).toBe(200);
  const saved = (await admin.call("GET", "/api/timetable/Aarav")).body;
  expect(saved.week.mon[0].name).toBe("Maths");
  expect(saved).toMatchObject({ source: "Tatva 4A.pdf", updated: "2026-11-23T20:12" });
  const bad = await admin.call("POST", "/api/timetable/Aarav", { week: { mon: [{ start: "8am", name: "x" }] } });
  expect(bad.status).toBe(400);
  expect((await client(server).call("GET", "/api/timetable/Aarav")).status).toBe(401);
});


test("one event can be opened by its id", async () => {
  const admin = await signInAdmin(server);
  const { body } = await admin.call("POST", "/api/calendar", { event: { title: "Drawing", date: "2026-11-04", repeat: "weekly" } });
  const r = await admin.call("GET", `/api/calendar/${body.event.id}`);
  expect(r.status).toBe(200);
  expect(r.body.title).toBe("Drawing");
  expect((await admin.call("GET", "/api/calendar/nothere")).status).toBe(404);
});

test("adding the same uploaded events again says they were already there", async () => {
  const admin = await signInAdmin(server);
  const events = [{ title: "Diwali", date: "2026-11-08" }, { title: "PTM", date: "2026-11-28" }];
  expect((await admin.call("POST", "/api/calendar/add-many", { events })).body).toEqual({ added: 2, already: 0 });
  const again = await admin.call("POST", "/api/calendar/add-many", { events: [...events, { title: "Sports day", date: "2026-12-05" }] });
  expect(again.body).toEqual({ added: 1, already: 2 });
  expect(bot.events.length).toBe(3);
});
