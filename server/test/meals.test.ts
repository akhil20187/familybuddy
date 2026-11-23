// Meals at home: grown-ups plan them; everyone, kids too, can see them.
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { client, freshServer, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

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

test("a grown-up plans meals and the family sees them; kids can look but not change", async () => {
  const admin = await signInAdmin(server);
  expect((await admin.call("POST", "/api/meals", { days: { "2026-11-24": { dinner: "Biryani" } } })).status).toBe(200);
  expect((await admin.call("GET", "/api/meals?from=2026-11-23&to=2026-11-29")).body.days["2026-11-24"].dinner).toBe("Biryani");
  const ipad = await signInAdmin(server);
  await ipad.call("POST", "/api/device");
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  expect((await ipad.call("GET", "/api/meals?from=2026-11-23&to=2026-11-29")).body.days["2026-11-24"].dinner).toBe("Biryani");
  expect((await ipad.call("POST", "/api/meals", { days: { "2026-11-24": { dinner: "Chips" } } })).status).toBe(401);
  expect((await client(server).call("GET", "/api/meals?from=2026-11-23&to=2026-11-29")).status).toBe(401);
  expect((await admin.call("GET", "/api/meals?from=soon&to=later")).status).toBe(400);
});
