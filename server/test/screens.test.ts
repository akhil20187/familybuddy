// Checks for what the Lists and Me screens need: lists, family, notes, AI choice, password, safety.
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

// ---- Lists ----
test("the Lists screen shows every list with its count", async () => {
  const admin = await signInAdmin(server);
  bot.lists = Object.assign(bot.lists, { groceries: [{ name: "milk", by: "Asha", added: "2026-11-23" }] });
  const r = await admin.call("GET", "/api/lists");
  expect(r.status).toBe(200);
  expect(r.body).toEqual([{ name: "groceries", count: 1, done: 0, archived: false, shared: "family" }]);
});

test("adding from the app records who added it", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  expect((await asha.call("POST", "/api/lists/groceries/items", { text: "Bread" })).status).toBe(201);
  const r = await asha.call("GET", "/api/lists/groceries");
  expect(r.body.items).toEqual([{ name: "bread", by: "Asha", added: "2026-11-23" }]);
});

test("ticking an item keeps it, marked bought by whoever ticked it, and it can be unticked", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  bot.lists.groceries = [{ name: "milk", by: null, added: "x" }, { name: "eggs", by: null, added: "x" }];
  expect((await asha.call("POST", "/api/lists/groceries/done", { item: "milk" })).status).toBe(200);
  const items = (await asha.call("GET", "/api/lists/groceries")).body.items;
  expect(items.map((i: any) => i.name)).toEqual(["milk", "eggs"]);
  expect(items[0].done.by).toBe("Asha");
  expect((await asha.call("POST", "/api/lists/groceries/undo", { item: "milk" })).status).toBe(200);
  expect((await asha.call("GET", "/api/lists/groceries")).body.items[0].done).toBeNull();
});

test("bought items can be archived, a list cleared, and a whole list archived", async () => {
  const admin = await signInAdmin(server);
  bot.lists.groceries = [{ name: "milk", by: null, added: "x", done: { by: "A", at: "t" } }, { name: "eggs", by: null, added: "x" }];
  expect((await admin.call("POST", "/api/lists/groceries/archive-bought")).status).toBe(200);
  expect((await admin.call("GET", "/api/lists")).body[0]).toMatchObject({ count: 1, done: 0 });
  expect((await admin.call("POST", "/api/lists/groceries/clear")).status).toBe(200);
  expect((await admin.call("GET", "/api/lists")).body[0]).toMatchObject({ count: 0 });
  expect((await admin.call("POST", "/api/lists/groceries/archive", { archived: true })).status).toBe(200);
  expect((await admin.call("GET", "/api/lists")).body[0].archived).toBe(true);
  expect((await admin.call("POST", "/api/lists/groceries/archive", { archived: false })).status).toBe(200);
  expect((await admin.call("GET", "/api/lists")).body[0].archived).toBe(false);
});

test("list actions need sign-in", async () => {
  for (const path of ["undo", "archive-bought", "clear", "archive"]) {
    expect((await client(server).call("POST", `/api/lists/groceries/${path}`, { item: "x" })).status).toBe(401);
  }
});

test("an empty item is refused", async () => {
  const admin = await signInAdmin(server);
  expect((await admin.call("POST", "/api/lists/groceries/items", { text: "  " })).status).toBe(400);
});

test("lists need sign-in", async () => {
  expect((await client(server).call("GET", "/api/lists")).status).toBe(401);
  expect((await client(server).call("POST", "/api/lists/groceries/items", { text: "x" })).status).toBe(401);
});

test("when Buddy is not running, the lists screen gets a plain message", async () => {
  const admin = await signInAdmin(server);
  await bot.close();
  const r = await admin.call("GET", "/api/lists");
  expect(r.status).toBe(502);
  expect(r.body.error).toBe("Buddy isn't answering right now. Try again in a minute.");
});

// ---- Me ----
test("everyone can see who is in the family", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const r = await asha.call("GET", "/api/family");
  expect(r.status).toBe(200);
  expect(r.body.map((p: any) => [p.username, p.role])).toEqual([["admin", "admin"], ["asha", "member"]]);
  expect(Object.keys(r.body[0]).sort()).toEqual(["id", "joinedAt", "name", "role", "username"]);
});

test("everyone can read what Buddy remembers", async () => {
  const admin = await signInAdmin(server);
  bot.facts.push({ id: "f00001", person: "Dadi", kind: "health", text: "Avoids sugar.", by: "buddy", at: "" });
  expect((await admin.call("GET", "/api/notes")).body).toEqual({ facts: bot.facts });
});

test("a member can change their own password", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  const r = await asha.call("POST", "/api/auth/change-password", { currentPassword: "member-pass-1", newPassword: "brand-new-pass-2" });
  expect(r.status).toBe(200);
  const again = client(server);
  expect((await again.call("POST", "/api/auth/sign-in/username", { username: "asha", password: "brand-new-pass-2" })).status).toBe(200);
});

// ---- AI choice ----
test("the admin picks the AI model; the key is kept scrambled and never shown again", async () => {
  const admin = await signInAdmin(server);
  const r = await admin.call("PUT", "/api/ai", { provider: "claude", model: "", key: "sk-ant-secret-9876" });
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ provider: "claude", keys: { claude: "…9876", sarvam: null } });
  expect(JSON.stringify(r.body)).not.toContain("sk-ant-secret");
  const stored = await server.pool.query(`SELECT value::text FROM settings WHERE key = 'ai'`);
  expect(stored.rows[0].value).not.toContain("sk-ant-secret");
  // Buddy was told, with the real key.
  expect(bot.ai.at(-1)).toMatchObject({ provider: "claude", key: "sk-ant-secret-9876" });
});

test("a member cannot see or change the AI model", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  expect((await asha.call("GET", "/api/ai")).status).toBe(403);
  expect((await asha.call("PUT", "/api/ai", { provider: "local" })).status).toBe(403);
});

test("a cloud model needs a key the first time", async () => {
  const admin = await signInAdmin(server);
  const r = await admin.call("PUT", "/api/ai", { provider: "sarvam" });
  expect(r.status).toBe(400);
  expect(r.body.error).toBe("Paste the key for this service first.");
  expect((await admin.call("PUT", "/api/ai", { provider: "mystery" })).status).toBe(400);
});

test("switching back keeps the earlier key", async () => {
  const admin = await signInAdmin(server);
  await admin.call("PUT", "/api/ai", { provider: "claude", key: "sk-ant-1111" });
  await admin.call("PUT", "/api/ai", { provider: "local", model: "qwen3.5:4b" });
  const back = await admin.call("PUT", "/api/ai", { provider: "claude" });
  expect(back.status).toBe(200);
  expect(bot.ai.at(-1)).toMatchObject({ provider: "claude", key: "sk-ant-1111" });
});

test("OpenAI, Gemini and OpenRouter each keep a key of their own", async () => {
  const admin = await signInAdmin(server);
  await admin.call("PUT", "/api/ai", { provider: "openai", key: "sk-openai-1111" });
  await admin.call("PUT", "/api/ai", { provider: "google", key: "gemini-2222" });
  const r = await admin.call("PUT", "/api/ai", { provider: "openrouter", model: "anthropic/claude-haiku-5.5", key: "sk-or-3333" });
  expect(r.status).toBe(200);
  expect(r.body.keys).toMatchObject({ openai: "…1111", google: "…2222", openrouter: "…3333" });
  expect(bot.ai.at(-1)).toMatchObject({ provider: "openrouter", model: "anthropic/claude-haiku-5.5", key: "sk-or-3333" });
  const back = await admin.call("PUT", "/api/ai", { provider: "openai" });
  expect(back.status).toBe(200);
  expect(bot.ai.at(-1)).toMatchObject({ provider: "openai", key: "sk-openai-1111" });
});

test("the thinking level is kept and handed to Buddy", async () => {
  const admin = await signInAdmin(server);
  const r = await admin.call("PUT", "/api/ai", { provider: "openai", key: "sk-openai-5555", effort: "high" });
  expect(r.status).toBe(200);
  expect(r.body.effort).toBe("high");
  expect(bot.ai.at(-1)).toMatchObject({ provider: "openai", effort: "high" });
  // Not sent again: the earlier pick stays.
  await admin.call("PUT", "/api/ai", { provider: "openai" });
  expect(bot.ai.at(-1)).toMatchObject({ effort: "high" });
  expect((await admin.call("PUT", "/api/ai", { provider: "openai", effort: "extreme" })).status).toBe(400);
  await admin.call("PUT", "/api/ai", { provider: "openai", effort: "" });
  expect(bot.ai.at(-1)).toMatchObject({ effort: "" });
});

test("if Buddy restarts, it gets the AI choice again", async () => {
  const admin = await signInAdmin(server);
  await admin.call("PUT", "/api/ai", { provider: "claude", key: "sk-ant-2222" });
  bot.ai.length = 0; // Buddy restarted and forgot
  await server.pollOutbox();
  expect(bot.ai.at(-1)).toMatchObject({ provider: "claude", key: "sk-ant-2222" });
});

test("without DATA_KEY the AI screen says what's missing", async () => {
  await server.close();
  server = await freshServer(bot, { dataKey: undefined });
  const admin = await signInAdmin(server);
  const r = await admin.call("PUT", "/api/ai", { provider: "claude", key: "sk-ant-3333" });
  expect(r.status).toBe(503);
  expect(r.body.error).toContain("DATA_KEY");
});

// ---- Safety ----
test("too many wrong passwords in a minute are slowed down", async () => {
  const c = client(server);
  let last = 0;
  for (let i = 0; i < 7; i++) {
    last = (await c.call("POST", "/api/auth/sign-in/username", { username: "admin", password: "wrong-" + i }, { "x-forwarded-for": "10.0.0.9" })).status;
  }
  expect(last).toBe(429);
});

test("guessing one person's password from many addresses is slowed down too", async () => {
  let last = 0;
  for (let i = 0; i < 31; i++) {
    // A fresh client each time means a fresh (faked) address each time.
    last = (await client(server).call("POST", "/api/auth/sign-in/username", { username: "admin", password: "wrong-" + i })).status;
  }
  expect(last).toBe(429);
  // Someone else can still sign in.
  const other = client(server);
  expect((await other.call("POST", "/api/auth/sign-in/username", { username: "nobody", password: "x-x-x-x-x" })).status).not.toBe(429);
});

test("a stranger's wrong guesses from one address don't lock the real person out", async () => {
  const stranger = client(server);
  for (let i = 0; i < 12; i++) {
    await stranger.call("POST", "/api/auth/sign-in/username", { username: "admin", password: "wrong-" + i }, { "x-forwarded-for": "10.9.9.9" });
  }
  // The admin, on their own phone, still gets in.
  expect((await signInAdmin(server).catch(() => null)) !== null).toBe(true);
});

test("signing in with the hidden email is closed, so it can't skip the limits", async () => {
  const r = await client(server).call("POST", "/api/auth/sign-in/email", { email: "admin@familybuddy.local", password: "admin-password-1" });
  expect(r.status).toBe(403);
});

test("tries sent all at once are all counted", async () => {
  const tries = Array.from({ length: 40 }, (_, i) =>
    client(server).call("POST", "/api/auth/sign-in/username", { username: "admin", password: "wrong-" + i }),
  );
  const statuses = (await Promise.all(tries)).map((r) => r.status);
  expect(statuses.filter((s) => s === 401).length).toBeLessThanOrEqual(30);
});

test("an odd username can't use up someone else's tries from an address", async () => {
  // The admin's own phone address.
  const home = "10.7.7.7";
  for (let i = 0; i < 12; i++) {
    await client(server).call("POST", "/api/auth/sign-in/username", { username: `admin|a:${home}`, password: "x" + i }, { "x-forwarded-for": "10.8.0." + i });
  }
  const admin = client(server);
  const r = await admin.call("POST", "/api/auth/sign-in/username", { username: "admin", password: "admin-password-1" }, { "x-forwarded-for": home });
  expect(r.status).toBe(200);
});


test("an item can be edited and deleted from the app", async () => {
  const admin = await signInAdmin(server);
  bot.lists.groceries = [{ name: "apple 3", by: null, added: "x" }, { name: "pear", by: null, added: "x" }];
  expect((await admin.call("POST", "/api/lists/groceries/edit", { item: "apple 3", text: "Apple, 3" })).status).toBe(200);
  const clash = await admin.call("POST", "/api/lists/groceries/edit", { item: "pear", text: "apple" });
  expect(clash.status).toBe(409);
  expect(clash.body.error).toBe("Apple is already on the list");
  expect((await admin.call("POST", "/api/lists/groceries/edit", { item: "pear", text: " " })).status).toBe(400);
  expect((await admin.call("POST", "/api/lists/groceries/delete", { item: "pear" })).status).toBe(200);
  expect((await admin.call("GET", "/api/lists/groceries")).body.items.map((i: any) => i.name)).toEqual(["apple"]);
  expect((await client(server).call("POST", "/api/lists/groceries/edit", { item: "apple", text: "x" })).status).toBe(401);
});

test("uploaded files can be read by Claude while chat stays local", async () => {
  const admin = await signInAdmin(server);
  const noKey = await admin.call("PUT", "/api/ai", { provider: "local", file_provider: "claude" });
  expect(noKey.status).toBe(400);
  expect(noKey.body.error).toBe("Paste your Claude key to have Claude read uploaded files.");
  const r = await admin.call("PUT", "/api/ai", { provider: "local", model: "qwen3.5:4b", file_provider: "claude", file_key: "sk-ant-files-4321" });
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ provider: "local", fileProvider: "claude", keys: { claude: "…4321" } });
  expect(bot.ai.at(-1)).toMatchObject({ provider: "local", file_provider: "claude", file_key: "sk-ant-files-4321" });
  // Switching back to "same as chat" stops sending the key for files.
  await admin.call("PUT", "/api/ai", { provider: "local", file_provider: "same" });
  expect(bot.ai.at(-1)).toMatchObject({ file_provider: "same", file_key: "" });
});
