import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { client, freshServer, joinAs, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

const GONE = "This reset link has been used or has expired. Ask the admin for a new one.";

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

const signIn = (username: string, password: string) =>
  client(server).call("POST", "/api/auth/sign-in/username", { username, password });

async function familyWithRavi() {
  const admin = await signInAdmin(server);
  const ravi = await joinAs(server, admin, "ravi", "Ravi");
  const id = (await ravi.call("GET", "/api/me")).body.id as string;
  return { admin, ravi, id };
}

const codeOf = (link: string) => link.split("/reset/")[1];

test("the admin makes a reset link, and the member picks a new password from it", async () => {
  const { admin, id } = await familyWithRavi();
  const made = await admin.call("POST", `/api/family/${id}/reset-link`);
  expect(made.status).toBe(201);
  expect(made.body.link).toMatch(/^http:\/\/localhost:8081\/reset\/[0-9a-f]{48}$/);
  const code = codeOf(made.body.link);
  expect((await client(server).call("GET", "/api/reset/" + code)).body).toEqual({ valid: true, name: "Ravi", username: "ravi" });

  const phone = client(server);
  const r = await phone.call("POST", "/api/reset", { code, password: "new-ravi-pass" });
  expect(r.status).toBe(200);
  expect(r.body.me).toMatchObject({ username: "ravi", role: "member" });
  expect((await phone.call("GET", "/api/me")).body).toMatchObject({ username: "ravi" });
  expect((await signIn("ravi", "new-ravi-pass")).status).toBe(200);
  expect((await signIn("ravi", "member-pass-1")).status).not.toBe(200);
});

test("a reset link works only once, and signs the member out everywhere else", async () => {
  const { admin, ravi, id } = await familyWithRavi();
  const code = codeOf((await admin.call("POST", `/api/family/${id}/reset-link`)).body.link);
  await client(server).call("POST", "/api/reset", { code, password: "new-ravi-pass" });
  expect((await ravi.call("GET", "/api/me")).status).toBe(401);
  expect((await client(server).call("GET", "/api/reset/" + code)).body).toEqual({ valid: false });
  const again = await client(server).call("POST", "/api/reset", { code, password: "someone-else-1" });
  expect(again.status).toBe(410);
  expect(again.body.error).toBe(GONE);
  expect((await signIn("ravi", "new-ravi-pass")).status).toBe(200);
});

test("two clicks at the same moment: only one sets the password", async () => {
  const { admin, id } = await familyWithRavi();
  const code = codeOf((await admin.call("POST", `/api/family/${id}/reset-link`)).body.link);
  const both = await Promise.all([
    client(server).call("POST", "/api/reset", { code, password: "first-pass-1" }),
    client(server).call("POST", "/api/reset", { code, password: "second-pass-2" }),
  ]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 410]);
});

test("a new link replaces the old one", async () => {
  const { admin, id } = await familyWithRavi();
  const first = codeOf((await admin.call("POST", `/api/family/${id}/reset-link`)).body.link);
  const second = codeOf((await admin.call("POST", `/api/family/${id}/reset-link`)).body.link);
  expect((await client(server).call("GET", "/api/reset/" + first)).body).toEqual({ valid: false });
  expect((await client(server).call("GET", "/api/reset/" + second)).body.valid).toBe(true);
});

test("an expired link is refused", async () => {
  const { admin, id } = await familyWithRavi();
  const code = codeOf((await admin.call("POST", `/api/family/${id}/reset-link`)).body.link);
  await server.pool.query(`UPDATE password_resets SET expires_at = now() - interval '1 minute'`);
  expect((await client(server).call("POST", "/api/reset", { code, password: "new-ravi-pass" })).status).toBe(410);
});

test("only the admin makes reset links, and not for themselves", async () => {
  const { admin, ravi, id } = await familyWithRavi();
  expect((await ravi.call("POST", `/api/family/${id}/reset-link`)).status).toBe(403);
  expect((await client(server).call("POST", `/api/family/${id}/reset-link`)).status).toBe(401);
  const adminId = (await admin.call("GET", "/api/me")).body.id;
  expect((await admin.call("POST", `/api/family/${adminId}/reset-link`)).status).toBe(400);
  expect((await admin.call("POST", `/api/family/nobody/reset-link`)).status).toBe(404);
});

test("a too-short password is refused, and the link still works", async () => {
  const { admin, id } = await familyWithRavi();
  const code = codeOf((await admin.call("POST", `/api/family/${id}/reset-link`)).body.link);
  expect((await client(server).call("POST", "/api/reset", { code, password: "short" })).status).toBe(400);
  expect((await client(server).call("GET", "/api/reset/" + code)).body.valid).toBe(true);
});
