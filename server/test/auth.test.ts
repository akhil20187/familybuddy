import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { client, freshServer, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

let bot: FakeBot;
let server: Server;
beforeEach(async () => {
  bot = await startFakeBot();
  server = await freshServer(bot);
});
afterEach(async () => {
  await server.close();
  await bot.close();
});

test("admin signs in with the .env username and password", async () => {
  const admin = await signInAdmin(server);
  const me = await admin.call("GET", "/api/me");
  expect(me.status).toBe(200);
  expect(me.body).toMatchObject({ username: "admin", role: "admin" });
});

test("a wrong password is refused", async () => {
  const c = client(server);
  const r = await c.call("POST", "/api/auth/sign-in/username", { username: "admin", password: "nope-nope-nope" });
  expect(r.status).toBe(401);
  expect((await c.call("GET", "/api/me")).status).toBe(401);
});

test("signing up directly, without an invite, is closed", async () => {
  const c = client(server);
  const r = await c.call("POST", "/api/auth/sign-up/email", {
    email: "x@y.z", password: "whatever-123", name: "X", username: "sneaky",
  });
  expect(r.status).toBe(403);
});

test("changing ADMIN_PASSWORD in .env takes effect on the next start", async () => {
  await server.close();
  server = await freshServer(bot, { adminPassword: "new-admin-pass-2" });
  // freshServer wipes, so start once more without wiping to prove the update path
  await server.close();
  const { createServer } = await import("../src/app.js");
  const { testConfig } = await import("./helpers.js");
  server = await createServer({ ...testConfig(bot.url), adminPassword: "third-pass-333" });
  const c = client(server);
  const r = await c.call("POST", "/api/auth/sign-in/username", { username: "admin", password: "third-pass-333" });
  expect(r.status).toBe(200);
});

test("the session cookie lasts about a year", async () => {
  const c = client(server);
  const r = await c.call("POST", "/api/auth/sign-in/username", { username: "admin", password: "admin-password-1" });
  const session = r.setCookie.find((s: string) => s.includes("session_token"))!;
  const maxAge = Number(/Max-Age=(\d+)/i.exec(session)![1]);
  expect(maxAge).toBeGreaterThanOrEqual(364 * 24 * 60 * 60);
});
