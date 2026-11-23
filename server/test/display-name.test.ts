// The admin can change a grown-up's display name; it shows at once on /api/me (the home page greeting) and in the family list.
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

test("the admin renames a grown-up and themself, and the new names show straight away", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const ashaId = (await asha.call("GET", "/api/me")).body.id;
  const adminId = (await admin.call("GET", "/api/me")).body.id;

  const renamed = await admin.call("POST", `/api/family/${ashaId}/name`, { name: "  Asha   Sharma " });
  expect(renamed.status).toBe(200);
  expect(renamed.body).toEqual({ name: "Asha Sharma" });
  expect((await asha.call("GET", "/api/me")).body.name).toBe("Asha Sharma");
  expect((await admin.call("GET", "/api/family")).body.map((p: { name: string }) => p.name)).toContain("Asha Sharma");

  expect((await admin.call("POST", `/api/family/${adminId}/name`, { name: "Akhil" })).status).toBe(200);
  expect((await admin.call("GET", "/api/me")).body.name).toBe("Akhil");
});

test("only the admin can rename, a name can't be empty, and an unknown person is a 404", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const adminId = (await admin.call("GET", "/api/me")).body.id;

  expect((await asha.call("POST", `/api/family/${adminId}/name`, { name: "Boss" })).status).toBe(403);
  expect((await client(server).call("POST", `/api/family/${adminId}/name`, { name: "Boss" })).status).toBe(401);
  expect((await admin.call("POST", `/api/family/${adminId}/name`, { name: "   " })).status).toBe(400);
  expect((await admin.call("POST", "/api/family/nobody/name", { name: "X" })).status).toBe(404);
  expect((await admin.call("GET", "/api/me")).body.name).not.toBe("Boss");
});
