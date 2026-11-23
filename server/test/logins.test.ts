// The logins vault: the admin saves website logins in Me; they're kept locked in the database,
// never shown again, and handed to Buddy (who signs in without the AI model seeing the password).
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { freshServer, joinAs, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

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

const PORTAL = { name: "School portal", url: "https://portal.school.example/login", username: "akhil@example.com", password: "S3cret-pass!" };

test("the admin saves a login: the list never shows the password, the database keeps it locked, Buddy gets it", async () => {
  const admin = await signInAdmin(server);
  const adminId = (await admin.call("GET", "/api/me")).body.id;
  const asha = await joinAs(server, admin, "asha", "Asha");
  const ashaId = (await asha.call("GET", "/api/me")).body.id;
  expect((await admin.call("POST", "/api/logins", PORTAL)).status).toBe(201);
  const list = (await admin.call("GET", "/api/logins")).body;
  expect(list).toEqual([expect.objectContaining({ name: "School portal", url: PORTAL.url, username: PORTAL.username, alwaysAllowed: false })]);
  expect(JSON.stringify(list)).not.toContain("S3cret");
  const raw = await server.pool.query(`SELECT * FROM logins`);
  expect(JSON.stringify(raw.rows)).not.toContain("S3cret"); // locked with DATA_KEY
  const handed = bot.logins.at(-1);
  expect(handed.logins).toEqual([PORTAL]);
  // Any grown-up in the family may use the saved logins (kids have no accounts, so never).
  expect([...handed.users].sort()).toEqual([adminId, ashaId].sort());
});

test("changing a login keeps the old password unless a new one is given; removing takes it away", async () => {
  const admin = await signInAdmin(server);
  await admin.call("POST", "/api/logins", PORTAL);
  const [login] = (await admin.call("GET", "/api/logins")).body;
  await admin.call("POST", `/api/logins/${login.id}/edit`, { username: "new@example.com", password: "" });
  expect(bot.logins.at(-1).logins[0]).toMatchObject({ username: "new@example.com", password: "S3cret-pass!" });
  await admin.call("POST", `/api/logins/${login.id}/edit`, { password: "Newer-pass" });
  expect(bot.logins.at(-1).logins[0].password).toBe("Newer-pass");
  expect((await admin.call("POST", `/api/logins/${login.id}/remove`)).status).toBe(200);
  expect((await admin.call("GET", "/api/logins")).body).toEqual([]);
  expect(bot.logins.at(-1).logins).toEqual([]);
});

test("only the admin can see or change logins", async () => {
  const admin = await signInAdmin(server);
  await admin.call("POST", "/api/logins", PORTAL);
  const asha = await joinAs(server, admin, "asha", "Asha");
  expect((await asha.call("GET", "/api/logins")).status).toBe(403);
  expect((await asha.call("POST", "/api/logins", { ...PORTAL, name: "Bank" })).status).toBe(403);
});

test("a login needs a name, an https address, a username and a password, and names are unique", async () => {
  const admin = await signInAdmin(server);
  expect((await admin.call("POST", "/api/logins", { ...PORTAL, url: "http://portal.school.example" })).status).toBe(422);
  expect((await admin.call("POST", "/api/logins", { ...PORTAL, password: "" })).status).toBe(422);
  await admin.call("POST", "/api/logins", PORTAL);
  expect((await admin.call("POST", "/api/logins", { ...PORTAL, name: "school PORTAL" })).status).toBe(409);
});

test("if Buddy restarts and forgets the logins, the server hands them over again", async () => {
  const admin = await signInAdmin(server);
  await admin.call("POST", "/api/logins", PORTAL);
  bot.logins.length = 0; // Buddy restarted: its memory is empty
  await server.pollOutbox();
  expect(bot.logins.at(-1).logins).toEqual([PORTAL]);
});

test("a login said Always allow to shows it, and can be set back to ask every time", async () => {
  const admin = await signInAdmin(server);
  const adminId = (await admin.call("GET", "/api/me")).body.id;
  await admin.call("POST", "/api/logins", PORTAL);
  bot.always[adminId] = ["sign_in:school portal"];
  const [login] = (await admin.call("GET", "/api/logins")).body;
  expect(login.alwaysAllowed).toBe(true);
  expect((await admin.call("POST", `/api/logins/${login.id}/ask-again`)).status).toBe(200);
  expect(bot.always[adminId]).toEqual([]);
});

test("someone who joins later can use the saved logins too", async () => {
  const admin = await signInAdmin(server);
  await admin.call("POST", "/api/logins", PORTAL);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const ashaId = (await asha.call("GET", "/api/me")).body.id;
  await server.pollOutbox();
  expect(bot.logins.at(-1).users).toContain(ashaId);
});
