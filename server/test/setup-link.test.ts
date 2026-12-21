import { afterEach, beforeEach, expect, test } from "vitest";
import { createServer, type Server } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { client, freshServer, startFakeBot, testConfig, type FakeBot } from "./helpers.js";

const CODE = "c0ffee".repeat(8);
const GONE = "This sign-in link has already been used. Sign in with your username and password.";

let bot: FakeBot;
let server: Server;
beforeEach(async () => {
  bot = await startFakeBot();
  server = await freshServer(bot, { adminPassword: undefined, adminSetupCode: CODE });
});
afterEach(async () => {
  await server.close();
  await bot.close();
});

const signIn = (password: string) =>
  client(server).call("POST", "/api/auth/sign-in/username", { username: "admin", password });

test("the admin picks their name and password from the link, and is signed in", async () => {
  expect((await client(server).call("GET", "/api/setup/" + CODE)).body).toEqual({ valid: true });
  const asha = client(server);
  const r = await asha.call("POST", "/api/setup", { code: CODE, name: "Asha  Rao", password: "family-pass-1" });
  expect(r.status).toBe(201);
  expect(r.body.me).toMatchObject({ username: "admin", name: "Asha Rao", role: "admin" });
  expect((await asha.call("GET", "/api/me")).body).toMatchObject({ username: "admin", name: "Asha Rao", role: "admin" });
  expect((await signIn("family-pass-1")).status).toBe(200);
});

test("the link works only once", async () => {
  await client(server).call("POST", "/api/setup", { code: CODE, name: "Asha", password: "family-pass-1" });
  expect((await client(server).call("GET", "/api/setup/" + CODE)).body).toEqual({ valid: false });
  const again = await client(server).call("POST", "/api/setup", { code: CODE, name: "Someone", password: "other-pass-2" });
  expect(again.status).toBe(410);
  expect(again.body.error).toBe(GONE);
  expect((await signIn("other-pass-2")).status).not.toBe(200);
  expect((await signIn("family-pass-1")).status).toBe(200);
});

test("two clicks at the same moment: only one gets in", async () => {
  const both = await Promise.all([
    client(server).call("POST", "/api/setup", { code: CODE, name: "One", password: "first-pass-1" }),
    client(server).call("POST", "/api/setup", { code: CODE, name: "Two", password: "second-pass-2" }),
  ]);
  expect(both.map((r) => r.status).sort()).toEqual([201, 410]);
});

test("a wrong code is refused", async () => {
  expect((await client(server).call("GET", "/api/setup/" + "0".repeat(48))).body).toEqual({ valid: false });
  const r = await client(server).call("POST", "/api/setup", { code: CODE.slice(1), name: "Asha", password: "family-pass-1" });
  expect(r.status).toBe(410);
});

test("before the link is used, nobody can sign in as the admin", async () => {
  expect((await signIn("")).status).not.toBe(200);
  expect((await signIn("admin-password-1")).status).not.toBe(200);
});

test("a too-short password or a missing name is refused, and the link still works", async () => {
  expect((await client(server).call("POST", "/api/setup", { code: CODE, name: "Asha", password: "short" })).status).toBe(400);
  expect((await client(server).call("POST", "/api/setup", { code: CODE, name: " ", password: "family-pass-1" })).status).toBe(400);
  expect((await client(server).call("GET", "/api/setup/" + CODE)).body).toEqual({ valid: true });
});

test("the password chosen from the link survives a restart", async () => {
  await client(server).call("POST", "/api/setup", { code: CODE, name: "Asha", password: "family-pass-1" });
  await server.close();
  server = await createServer({ ...testConfig(bot.url), adminPassword: undefined, adminSetupCode: CODE });
  expect((await signIn("family-pass-1")).status).toBe(200);
  expect((await client(server).call("GET", "/api/setup/" + CODE)).body).toEqual({ valid: false });
});

test("without a setup code there is no link", async () => {
  await server.close();
  server = await freshServer(bot);
  expect((await client(server).call("GET", "/api/setup/" + CODE)).body).toEqual({ valid: false });
});

test("settings: ADMIN_PASSWORD may be left out only when ADMIN_SETUP_CODE is set", () => {
  const base = { DATABASE_URL: "postgres://x", ADMIN_USERNAME: "admin", AUTH_SECRET: "s", WORKER_SECRET: "w" };
  expect(() => readConfig({ ...base })).toThrow(/ADMIN_PASSWORD/);
  expect(readConfig({ ...base, ADMIN_SETUP_CODE: CODE })).toMatchObject({ adminPassword: undefined, adminSetupCode: CODE });
  expect(() => readConfig({ ...base, ADMIN_SETUP_CODE: "short" })).toThrow(/ADMIN_SETUP_CODE/);
});

test("a new code opens a new link, for when the admin forgets their password", async () => {
  await client(server).call("POST", "/api/setup", { code: CODE, name: "Asha", password: "family-pass-1" });
  const NEW = "beef01".repeat(8);
  await server.close();
  server = await createServer({ ...testConfig(bot.url), adminPassword: undefined, adminSetupCode: NEW });
  expect((await client(server).call("GET", "/api/setup/" + CODE)).body).toEqual({ valid: false });
  expect((await client(server).call("GET", "/api/setup/" + NEW)).body).toEqual({ valid: true });
  const r = await client(server).call("POST", "/api/setup", { code: NEW, name: "Asha Rao", password: "fresh-pass-2" });
  expect(r.status).toBe(201);
  expect((await signIn("fresh-pass-2")).status).toBe(200);
  expect((await signIn("family-pass-1")).status).not.toBe(200);
  expect((await client(server).call("GET", "/api/setup/" + NEW)).body).toEqual({ valid: false });
});

test("a link used on an older version stays closed after updating", async () => {
  await client(server).call("POST", "/api/setup", { code: CODE, name: "Asha", password: "family-pass-1" });
  // How older versions noted it: only the time it was used.
  await server.pool.query(`UPDATE settings SET value = to_jsonb(now()) WHERE key = 'admin_setup_done'`);
  await server.close();
  server = await createServer({ ...testConfig(bot.url), adminPassword: undefined, adminSetupCode: CODE });
  expect((await client(server).call("GET", "/api/setup/" + CODE)).body).toEqual({ valid: false });
  expect((await signIn("family-pass-1")).status).toBe(200);
});
