import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { client, freshServer, joinAs, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

const CODE = "c0ffee".repeat(8);

let bot: FakeBot;
let server: Server;
beforeEach(async () => {
  bot = await startFakeBot();
  server = await freshServer(bot, { adminSetupCode: CODE });
});
afterEach(async () => {
  await server.close();
  await bot.close();
});

const stats = (auth?: string) => client(server).call("GET", "/api/stats", undefined, auth ? { authorization: auth } : {});

test("the sign-up sees counts only, with the server's setup code", async () => {
  const admin = await signInAdmin(server);
  await joinAs(server, admin, "ravi", "Ravi");
  const r = await stats(`Bearer ${CODE}`);
  expect(r.status).toBe(200);
  expect(Object.keys(r.body).sort()).toEqual(["activeThisWeek", "lastActive", "messagesThisWeek", "people"]);
  expect(r.body.people).toBe(2);
  expect(r.body.messagesThisWeek).toBe(0);
  expect(new Date(r.body.lastActive).getTime()).toBeGreaterThan(Date.now() - 60_000);
});

test("without the right code there are no counts", async () => {
  expect((await stats()).status).toBe(401);
  expect((await stats(`Bearer ${"0".repeat(48)}`)).status).toBe(401);
});

test("a Family Buddy without a setup code has no counts at all", async () => {
  await server.close();
  server = await freshServer(bot);
  expect((await stats(`Bearer ${CODE}`)).status).toBe(404);
});
