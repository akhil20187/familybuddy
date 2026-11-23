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
  await bot.close();
});

const CODE = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const GONE = "This invite has been used or has expired. Ask for a new one.";

test("admin makes an invite with a code and link", async () => {
  const admin = await signInAdmin(server);
  const r = await admin.call("POST", "/api/invites");
  expect(r.status).toBe(201);
  expect(r.body.code).toMatch(CODE);
  expect(r.body.link).toBe("http://localhost:8081/join/" + r.body.code);
  expect((await client(server).call("GET", "/api/join/" + r.body.code)).body).toEqual({ valid: true });
});

test("a member cannot make or list invites", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  expect((await asha.call("POST", "/api/invites")).status).toBe(403);
  expect((await asha.call("GET", "/api/invites")).status).toBe(403);
  expect((await client(server).call("POST", "/api/invites")).status).toBe(401);
});

test("joining with a code signs you in, and the code is then used", async () => {
  const admin = await signInAdmin(server);
  const { body: invite } = await admin.call("POST", "/api/invites");
  const asha = client(server);
  const r = await asha.call("POST", "/api/join", { code: invite.code, name: "Asha", username: "asha", password: "member-pass-1" });
  expect(r.status).toBe(201);
  expect(r.body.me).toMatchObject({ username: "asha", name: "Asha", role: "member" });
  expect((await asha.call("GET", "/api/me")).body).toMatchObject({ username: "asha" });
  const list = await admin.call("GET", "/api/invites");
  expect(list.body.find((i: any) => i.code === invite.code).status).toBe("used");
  expect((await client(server).call("GET", "/api/join/" + invite.code)).body).toEqual({ valid: false });
});

test("a code works only once", async () => {
  const admin = await signInAdmin(server);
  const { body: invite } = await admin.call("POST", "/api/invites");
  await client(server).call("POST", "/api/join", { code: invite.code, name: "Asha", username: "asha", password: "member-pass-1" });
  const again = await client(server).call("POST", "/api/join", { code: invite.code, name: "Ravi", username: "ravi", password: "member-pass-1" });
  expect(again.status).toBe(410);
  expect(again.body.error).toBe(GONE);
});

test("a code older than 7 days has expired", async () => {
  const admin = await signInAdmin(server);
  const { body: invite } = await admin.call("POST", "/api/invites");
  await server.pool.query("UPDATE invites SET expires_at = now() - interval '1 minute' WHERE code = $1", [invite.code]);
  const r = await client(server).call("POST", "/api/join", { code: invite.code, name: "Asha", username: "asha", password: "member-pass-1" });
  expect(r.status).toBe(410);
  expect(r.body.error).toBe(GONE);
  expect((await admin.call("GET", "/api/invites")).body[0].status).toBe("expired");
});

test("an invite lasts 7 days", async () => {
  const admin = await signInAdmin(server);
  const { body: invite } = await admin.call("POST", "/api/invites");
  const days = (new Date(invite.expiresAt).getTime() - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(6.99);
  expect(days).toBeLessThan(7.01);
});

test("a taken username is refused and the invite stays open", async () => {
  const admin = await signInAdmin(server);
  await joinAs(server, admin, "asha");
  const { body: invite } = await admin.call("POST", "/api/invites");
  const r = await client(server).call("POST", "/api/join", { code: invite.code, name: "Asha 2", username: "asha", password: "member-pass-1" });
  expect(r.status).toBe(409);
  expect(r.body.error).toBe("That username is taken");
  expect((await client(server).call("GET", "/api/join/" + invite.code)).body).toEqual({ valid: true });
});

test("weak passwords and odd usernames are refused", async () => {
  const admin = await signInAdmin(server);
  const { body: invite } = await admin.call("POST", "/api/invites");
  const short = await client(server).call("POST", "/api/join", { code: invite.code, name: "A", username: "asha", password: "short" });
  expect(short.status).toBe(400);
  const odd = await client(server).call("POST", "/api/join", { code: invite.code, name: "A", username: "Asha Rao!", password: "member-pass-1" });
  expect(odd.status).toBe(400);
  expect((await client(server).call("GET", "/api/join/" + invite.code)).body).toEqual({ valid: true });
});

test("members cannot change their own name or username behind the app's back", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  const r = await asha.call("POST", "/api/auth/update-user", { name: "Admin", username: "boss" });
  expect(r.status).toBe(403);
  expect((await asha.call("GET", "/api/me")).body).toMatchObject({ username: "asha", name: "asha" });
});

test("a username whose hidden email is already used gets the plain 'taken' answer, not a crash", async () => {
  const admin = await signInAdmin(server);
  await joinAs(server, admin, "mem");
  // An account that once had the username 'mem' still holds mem@familybuddy.local.
  await server.pool.query(`UPDATE "user" SET username = 'other' WHERE username = 'mem'`);
  const { body: invite } = await admin.call("POST", "/api/invites");
  const r = await client(server).call("POST", "/api/join", { code: invite.code, name: "Mem", username: "mem", password: "member-pass-1" });
  expect(r.status).toBe(409);
  expect(r.body.error).toBe("That username is taken");
  expect((await client(server).call("GET", "/api/join/" + invite.code)).body).toEqual({ valid: true });
});
