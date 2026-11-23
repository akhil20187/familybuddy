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

test("a member's message goes to Buddy and both are kept", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const me = (await asha.call("GET", "/api/me")).body;
  const r = await asha.call("POST", "/api/messages", { text: "hello" });
  expect(r.status).toBe(201);
  expect(r.body.mine).toMatchObject({ sender: "me", text: "hello" });
  expect(r.body.reply).toMatchObject({ sender: "buddy", text: "ok: hello" });
  expect(bot.received).toMatchObject([{ chat_id: "app:" + me.id, name: "Asha", user_id: me.id, text: "hello" }]);
  const list = await asha.call("GET", "/api/messages");
  expect(list.body.map((m: any) => [m.sender, m.text])).toEqual([["me", "hello"], ["buddy", "ok: hello"]]);
});

test("one member cannot see another's chat", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  const ravi = await joinAs(server, admin, "ravi");
  await asha.call("POST", "/api/messages", { text: "secret plan" });
  expect((await ravi.call("GET", "/api/messages")).body).toEqual([]);
});

test("signed-out people cannot read or send", async () => {
  expect((await client(server).call("GET", "/api/messages")).status).toBe(401);
  expect((await client(server).call("POST", "/api/messages", { text: "hi" })).status).toBe(401);
});

test("an empty or huge message is refused", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  expect((await asha.call("POST", "/api/messages", { text: "   " })).status).toBe(400);
  expect((await asha.call("POST", "/api/messages", { text: "x".repeat(4001) })).status).toBe(400);
});

test("when Buddy is not running, the message is kept and a plain error comes back", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  await bot.close();
  const r = await asha.call("POST", "/api/messages", { text: "anyone there?" });
  expect(r.status).toBe(502);
  expect(r.body.error).toBe("Buddy isn't answering right now. Your message is saved; try again in a minute.");
  expect(r.body.mine).toMatchObject({ text: "anyone there?" });
  expect((await asha.call("GET", "/api/messages")).body.map((m: any) => m.text)).toEqual(["anyone there?"]);
});

test("a reminder in the bot's outbox shows up in that person's chat, once", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  const ravi = await joinAs(server, admin, "ravi");
  const me = (await asha.call("GET", "/api/me")).body;
  bot.outbox.push({ id: 1, chat_id: "app:" + me.id, text: "Reminder: bins out tonight", at: "2026-11-23T19:00:00" });
  bot.outbox.push({ id: 2, chat_id: "app:nobody-like-this", text: "lost", at: "2026-11-23T19:00:00" });
  await server.pollOutbox();
  await server.pollOutbox();
  const list = (await asha.call("GET", "/api/messages")).body;
  expect(list.map((m: any) => [m.sender, m.text])).toEqual([["buddy", "Reminder: bins out tonight"]]);
  expect((await ravi.call("GET", "/api/messages")).body).toEqual([]);
});

test("the outbox is collected only from where it left off", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  const me = (await asha.call("GET", "/api/me")).body;
  bot.outbox.push({ id: 5, chat_id: "app:" + me.id, text: "one", at: "x" });
  await server.pollOutbox();
  bot.outbox.push({ id: 6, chat_id: "app:" + me.id, text: "two", at: "x" });
  await server.pollOutbox();
  expect((await asha.call("GET", "/api/messages")).body.map((m: any) => m.text)).toEqual(["one", "two"]);
});

test("a reply that comes after the server stopped waiting still reaches the chat, once", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  bot.options.delayMs = 2500; // longer than the server waits in the checks (2 s)
  const r = await asha.call("POST", "/api/messages", { text: "slow one" });
  expect(r.status).toBe(502);
  await new Promise((done) => setTimeout(done, 800));
  await server.pollOutbox();
  await server.pollOutbox();
  const texts = (await asha.call("GET", "/api/messages")).body.map((m: any) => m.text);
  expect(texts).toEqual(["slow one", "ok: slow one"]);
});

test("a reply that arrives both ways is shown once", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha");
  await asha.call("POST", "/api/messages", { text: "hello" });
  await server.pollOutbox();
  const texts = (await asha.call("GET", "/api/messages")).body.map((m: any) => m.text);
  expect(texts).toEqual(["hello", "ok: hello"]);
});
