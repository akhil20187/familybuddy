// The family's name ("Sharma"), shown as "Sharma Buddy". Any grown-up can set it; everyone sees it.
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

test("no name yet, then any grown-up sets it and everyone sees it", async () => {
  const admin = await signInAdmin(server);
  expect((await admin.call("GET", "/api/family-name")).body).toEqual({ name: "" });
  const asha = await joinAs(server, admin, "asha", "Asha");
  expect((await asha.call("PUT", "/api/family-name", { name: "  Sharma  family " })).status).toBe(200);
  expect((await admin.call("GET", "/api/family-name")).body).toEqual({ name: "Sharma family" });
});

test("a name can be cleared, and is kept short", async () => {
  const admin = await signInAdmin(server);
  await admin.call("PUT", "/api/family-name", { name: "x".repeat(80) });
  expect((await admin.call("GET", "/api/family-name")).body.name).toHaveLength(30);
  await admin.call("PUT", "/api/family-name", { name: "" });
  expect((await admin.call("GET", "/api/family-name")).body).toEqual({ name: "" });
});

test("kids on the family iPad see it but can't change it; strangers see nothing", async () => {
  const admin = await signInAdmin(server);
  await admin.call("PUT", "/api/family-name", { name: "Sharma" });
  const ipad = await signInAdmin(server);
  await ipad.call("POST", "/api/device");
  expect((await ipad.call("GET", "/api/family-name")).body).toEqual({ name: "Sharma" }); // Who's using?
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  expect((await ipad.call("GET", "/api/family-name")).body).toEqual({ name: "Sharma" });
  expect((await ipad.call("PUT", "/api/family-name", { name: "Aarav's" })).status).toBe(401);
  expect((await client(server).call("GET", "/api/family-name")).status).toBe(401);
});

test("the name typed on the sign-up is saved once, without a leading 'The'", async () => {
  await server.close();
  server = await freshServer(bot, { familyName: "  The   Raos " });
  const admin = await signInAdmin(server);
  expect((await admin.call("GET", "/api/family-name")).body).toEqual({ name: "Raos" });
  // The family changes it; a restart doesn't put the sign-up name back.
  await admin.call("PUT", "/api/family-name", { name: "Rao family" });
  await server.close();
  const { createServer } = await import("../src/app.js");
  const { testConfig } = await import("./helpers.js");
  server = await createServer({ ...testConfig(bot.url), familyName: "The Raos" });
  const again = await signInAdmin(server);
  expect((await again.call("GET", "/api/family-name")).body).toEqual({ name: "Rao family" });
});
