// Food in school: grown-ups upload and fix the menu; everyone (kids too) can see it; kids vote.
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { client, freshServer, joinAs, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

let bot: FakeBot;
let server: Server;
beforeEach(async () => {
  bot = await startFakeBot();
  server = await freshServer(bot);
  bot.people.push({ id: "p1", name: "Aarav", kind: "kid", class_name: "3B", colour: "#2F6DB5" });
});
afterEach(async () => {
  await server.close();
  await bot.close().catch(() => {});
});

async function kidIpad() {
  const ipad = await signInAdmin(server);
  await ipad.call("POST", "/api/device");
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  return ipad;
}

test("a grown-up uploads a menu, Buddy reads it for the chosen week, and saving puts it on the days", async () => {
  const admin = await signInAdmin(server);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" }), "menu.png");
  form.append("week", "2026-11-23");
  const read = await server.app.request("/api/food/read", {
    method: "POST",
    body: form,
    headers: { cookie: admin.cookie, origin: "http://localhost:8081", "x-forwarded-for": "10.9.9.9" },
  });
  expect(read.status).toBe(200);
  const { days } = await read.json();
  expect(days["2026-11-23"].lunch).toBe("Rajma rice");
  expect(bot.uploads[0]).toMatchObject({ kind: "image/png", filename: "menu.png", week: "2026-11-23" });
  expect((await admin.call("POST", "/api/food", { days, source: "menu.png" })).status).toBe(200);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const week = (await asha.call("GET", "/api/food?from=2026-11-23&to=2026-11-29")).body;
  expect(week.days["2026-11-23"]).toMatchObject({ breakfast: "Poha", lunch: "Rajma rice" });
});

test("a kid sees the menu and says Yum or Not for me, as themselves", async () => {
  bot.food.days["2026-11-24"] = { breakfast: "Idli", snack: "", lunch: "Veg pulao", note: "" };
  const ipad = await kidIpad();
  expect((await ipad.call("GET", "/api/food?from=2026-11-23&to=2026-11-29")).body.days["2026-11-24"].lunch).toBe("Veg pulao");
  expect((await ipad.call("POST", "/api/food/vote", { date: "2026-11-24", vote: "yum", kid: "Aarvi" })).status).toBe(200);
  expect(bot.food.votes).toEqual({ "2026-11-24": { Aarav: "yum" } });
});

test("kids can't change the menu, and grown-ups don't vote for kids", async () => {
  const ipad = await kidIpad();
  expect((await ipad.call("POST", "/api/food", { days: { "2026-11-24": { lunch: "Chips" } } })).status).toBe(401);
  const admin = await signInAdmin(server);
  expect((await admin.call("POST", "/api/food/vote", { date: "2026-11-24", vote: "yum" })).status).toBe(403);
  expect((await client(server).call("GET", "/api/food?from=2026-11-23&to=2026-11-29")).status).toBe(401);
});
