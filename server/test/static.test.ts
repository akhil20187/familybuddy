import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { client, freshServer, startFakeBot, type FakeBot } from "./helpers.js";

let bot: FakeBot;
let server: Server;
beforeEach(async () => {
  bot = await startFakeBot();
  const dist = mkdtempSync(path.join(tmpdir(), "dist-"));
  writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>Buddy</title><div id=root></div>");
  writeFileSync(path.join(dist, "manifest.json"), '{"name":"Buddy"}');
  server = await freshServer(bot, { appDist: dist });
});
afterEach(async () => {
  await server.close();
  await bot.close();
});

test("an invite link opens the app's page", async () => {
  const r = await client(server).call("GET", "/join/ABCD-EFGH");
  expect(r.status).toBe(200);
  expect(r.body).toContain("<title>Buddy</title>");
});

test("the app's own files are served as they are", async () => {
  const r = await client(server).call("GET", "/manifest.json");
  expect(r.body).toEqual({ name: "Buddy" });
});

test("an unknown /api address is not answered with the app page", async () => {
  expect((await client(server).call("GET", "/api/nothing-here")).status).toBe(404);
});
