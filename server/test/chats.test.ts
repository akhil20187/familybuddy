// Several chats ("threads") with Buddy per person.
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { moveOldMessagesIntoThreads } from "../src/db.js";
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

const texts = (r: { body: any[] }) => r.body.map((m) => m.text);

async function asha() {
  const admin = await signInAdmin(server);
  const c = await joinAs(server, admin, "asha", "Asha");
  const me = (await c.call("GET", "/api/me")).body;
  return { c, me };
}

test("a new chat starts empty, keeps its own messages, and tells Buddy which thread it is", async () => {
  const { c, me } = await asha();
  const first = (await c.call("POST", "/api/chats")).body;
  await c.call("POST", `/api/chats/${first.id}/messages`, { text: "groceries please" });
  const second = await c.call("POST", "/api/chats");
  expect(second.status).toBe(201);
  expect(second.body).toMatchObject({ title: null, last: null });
  expect((await c.call("GET", `/api/chats/${second.body.id}/messages`)).body).toEqual([]);
  const r = await c.call("POST", `/api/chats/${second.body.id}/messages`, { text: "what is for dinner?" });
  expect(r.body.reply).toMatchObject({ sender: "buddy", text: "ok: what is for dinner?" });
  expect(texts(await c.call("GET", `/api/chats/${first.id}/messages`))).toEqual(["groceries please", "ok: groceries please"]);
  expect(texts(await c.call("GET", `/api/chats/${second.body.id}/messages`))).toEqual(["what is for dinner?", "ok: what is for dinner?"]);
  expect(bot.received.map((m) => [m.chat_id, m.thread])).toEqual([
    ["app:" + me.id, String(first.id)],
    ["app:" + me.id, String(second.body.id)],
  ]);
});

test("the chats list shows each chat's title, newest message and time, most recent first", async () => {
  const { c } = await asha();
  const a = (await c.call("POST", "/api/chats")).body;
  await c.call("POST", `/api/chats/${a.id}/messages`, { text: "Add milk to groceries\nand eggs" });
  const b = (await c.call("POST", "/api/chats")).body;
  await c.call("POST", `/api/chats/${b.id}/messages`, { text: "x".repeat(60) });
  const list = (await c.call("GET", "/api/chats")).body;
  expect(list.map((t: any) => t.id)).toEqual([b.id, a.id]);
  expect(list[1]).toMatchObject({ title: "Add milk to groceries", last: { sender: "buddy", text: "ok: Add milk to groceries\nand eggs" } });
  expect(list[0].title).toBe("x".repeat(39) + "…");
  expect(typeof list[0].last.createdAt).toBe("string");
});

test("tapping New chat twice gives the same empty chat", async () => {
  const { c } = await asha();
  const one = (await c.call("POST", "/api/chats")).body;
  const two = (await c.call("POST", "/api/chats")).body;
  expect(two.id).toBe(one.id);
  expect((await c.call("GET", "/api/chats")).body).toHaveLength(1);
});

test("nobody can read or write someone else's chat", async () => {
  const { c } = await asha();
  const mine = (await c.call("POST", "/api/chats")).body;
  await c.call("POST", `/api/chats/${mine.id}/messages`, { text: "secret plan" });
  const admin = await signInAdmin(server);
  const ravi = await joinAs(server, admin, "ravi");
  expect((await ravi.call("GET", `/api/chats/${mine.id}/messages`)).status).toBe(404);
  expect((await ravi.call("POST", `/api/chats/${mine.id}/messages`, { text: "hi" })).status).toBe(404);
  expect((await ravi.call("GET", `/api/chats/${mine.id}`)).status).toBe(404);
  expect((await ravi.call("GET", "/api/chats")).body).toEqual([]);
  expect((await ravi.call("GET", `/api/chats/abc/messages`)).status).toBe(404);
  expect((await client(server).call("GET", "/api/chats")).status).toBe(401);
});

test("a reminder lands in the chat used most recently", async () => {
  const { c, me } = await asha();
  const a = (await c.call("POST", "/api/chats")).body;
  await c.call("POST", `/api/chats/${a.id}/messages`, { text: "one" });
  const b = (await c.call("POST", "/api/chats")).body;
  await c.call("POST", `/api/chats/${b.id}/messages`, { text: "two" });
  await c.call("POST", `/api/chats/${a.id}/messages`, { text: "three" });
  await server.pollOutbox(); // the replies, already shown
  bot.outbox.push({ id: 5000, chat_id: "app:" + me.id, text: "Reminder: bins out", at: "x" });
  await server.pollOutbox();
  expect(texts(await c.call("GET", `/api/chats/${a.id}/messages`))).toEqual(["one", "ok: one", "three", "ok: three", "Reminder: bins out"]);
  expect(texts(await c.call("GET", `/api/chats/${b.id}/messages`))).toEqual(["two", "ok: two"]);
});

test("a reminder for someone with no chat yet starts their first chat", async () => {
  const { c, me } = await asha();
  bot.outbox.push({ id: 7, chat_id: "app:" + me.id, text: "Reminder: dentist", at: "x" });
  await server.pollOutbox();
  const list = (await c.call("GET", "/api/chats")).body;
  expect(list).toHaveLength(1);
  expect(list[0].last).toMatchObject({ sender: "buddy", text: "Reminder: dentist" });
});

test("a late reply goes back to the chat it answers, not the newest one", async () => {
  const { c } = await asha();
  const a = (await c.call("POST", "/api/chats")).body;
  bot.options.delayMs = 2500; // longer than the server waits in the checks
  expect((await c.call("POST", `/api/chats/${a.id}/messages`, { text: "slow one" })).status).toBe(502);
  bot.options.delayMs = 0;
  const b = (await c.call("POST", "/api/chats")).body;
  await c.call("POST", `/api/chats/${b.id}/messages`, { text: "quick one" });
  await new Promise((done) => setTimeout(done, 800));
  await server.pollOutbox();
  expect(texts(await c.call("GET", `/api/chats/${a.id}/messages`))).toEqual(["slow one", "ok: slow one"]);
  expect(texts(await c.call("GET", `/api/chats/${b.id}/messages`))).toEqual(["quick one", "ok: quick one"]);
});

test("messages from before chats were split end up in a first chat, which uses Buddy's old history", async () => {
  const { c, me } = await asha();
  await server.pool.query(
    `INSERT INTO messages (user_id, sender, text, created_at) VALUES ($1, 'me', 'old hello', now() - interval '2 days'),
       ($1, 'buddy', 'old reply', now() - interval '2 days')`,
    [me.id],
  );
  await moveOldMessagesIntoThreads(server.pool);
  await moveOldMessagesIntoThreads(server.pool); // running it again changes nothing
  const list = (await c.call("GET", "/api/chats")).body;
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ title: "Me and Buddy", last: { text: "old reply" } });
  expect(texts(await c.call("GET", `/api/chats/${list[0].id}/messages`))).toEqual(["old hello", "old reply"]);
  await c.call("POST", `/api/chats/${list[0].id}/messages`, { text: "still here?" });
  expect(bot.received.at(-1)).not.toHaveProperty("thread");
  // A new chat gets a thread of its own.
  const fresh = (await c.call("POST", "/api/chats")).body;
  await c.call("POST", `/api/chats/${fresh.id}/messages`, { text: "fresh start" });
  expect(bot.received.at(-1)!.thread).toBe(String(fresh.id));
});
