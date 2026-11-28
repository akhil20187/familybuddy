// Yes / Always allow / No buttons in the app chat: Buddy asks before a step that matters, and
// only the person asked can tap; the tap is passed on to Buddy, whose reply lands in the chat once.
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

/** Asha has a chat, and Buddy has left a question with buttons in it. */
async function asked(choices = ["yes", "no"]) {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const me = (await asha.call("GET", "/api/me")).body;
  const chat = (await asha.call("POST", "/api/chats")).body;
  await asha.call("POST", `/api/chats/${chat.id}/messages`, { text: "sign in to the school portal" });
  bot.outbox.push({ id: 900, chat_id: `app:${me.id}#${chat.id}`, text: "Asha, shall I do this?\n\nbrowser", at: "x", ask: "q1", choices });
  await server.pollOutbox();
  const messages = (await asha.call("GET", `/api/chats/${chat.id}/messages`)).body;
  return { admin, asha, me, chat, question: messages.at(-1) };
}

test("the question shows in the chat with its buttons, still open", async () => {
  const { question } = await asked();
  expect(question).toMatchObject({ sender: "buddy", ask: { choices: ["yes", "no"], state: "open" } });
  expect(JSON.stringify(question)).not.toContain("q1"); // Buddy's own number for it stays on the server
});

test("the person asked taps Yes: Buddy is told, and its reply is added once", async () => {
  const { asha, me, chat, question } = await asked();
  const r = await asha.call("POST", `/api/chats/${chat.id}/messages/${question.id}/answer`, { choice: "yes" });
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ state: "yes", reply: { sender: "buddy", text: "Done: yes" } });
  expect(bot.taps).toEqual([{ number: "q1", choice: "yes", user_id: me.id }]);
  await server.pollOutbox(); // the reply is also in the outbox: not added twice
  const texts = (await asha.call("GET", `/api/chats/${chat.id}/messages`)).body.map((m: any) => m.text);
  expect(texts.filter((t: string) => t === "Done: yes")).toHaveLength(1);
  const shown = (await asha.call("GET", `/api/chats/${chat.id}/messages`)).body.find((m: any) => m.id === question.id);
  expect(shown.ask.state).toBe("yes");
});

test("a question can be answered only once, and only with a button it offered", async () => {
  const { asha, chat, question } = await asked();
  expect((await asha.call("POST", `/api/chats/${chat.id}/messages/${question.id}/answer`, { choice: "always" })).status).toBe(400);
  expect((await asha.call("POST", `/api/chats/${chat.id}/messages/${question.id}/answer`, { choice: "no" })).status).toBe(200);
  expect((await asha.call("POST", `/api/chats/${chat.id}/messages/${question.id}/answer`, { choice: "yes" })).status).toBe(409);
});

test("Always allow is passed on when it was offered", async () => {
  const { asha, chat, question } = await asked(["yes", "always", "no"]);
  const r = await asha.call("POST", `/api/chats/${chat.id}/messages/${question.id}/answer`, { choice: "always" });
  expect(r.body.state).toBe("always");
});

test("nobody else can tap someone's question", async () => {
  const { admin, chat, question } = await asked();
  expect((await admin.call("POST", `/api/chats/${chat.id}/messages/${question.id}/answer`, { choice: "yes" })).status).toBe(404);
  expect(bot.taps).toEqual([]);
});

test("a code box: the code is passed straight to Buddy and never stored by the server", async () => {
  const { asha, me, chat, question } = await asked(["code", "no"]);
  expect(question.ask.choices).toEqual(["code", "no"]);
  const bad = await asha.call("POST", `/api/chats/${chat.id}/messages/${question.id}/answer`, { choice: "code", code: "12; rm" });
  expect(bad.status).toBe(422); // they can type it again
  const r = await asha.call("POST", `/api/chats/${chat.id}/messages/${question.id}/answer`, { choice: "code", code: "482913" });
  expect(r.status).toBe(200);
  expect(r.body.state).toBe("code");
  expect(bot.taps.at(-1)).toEqual({ number: "q1", choice: "code", code: "482913", user_id: me.id });
  const stored = await server.pool.query(`SELECT * FROM messages`);
  expect(JSON.stringify(stored.rows)).not.toContain("482913");
});

test("a question Buddy asks while answering is in the chat as soon as the reply is, without waiting for the regular check", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const chat = (await asha.call("POST", "/api/chats")).body;
  bot.options.duringTurn = (msg) =>
    bot.outbox.push({ id: 900, chat_id: `${msg.chat_id}#${msg.thread}`, text: "Asha, shall I sign in?", at: "x", ask: "q1", choices: ["yes", "no"] });
  const sent = await asha.call("POST", `/api/chats/${chat.id}/messages`, { text: "check the school portal" });
  expect(sent.body.reply.text).toBe("ok: check the school portal");
  const messages = (await asha.call("GET", `/api/chats/${chat.id}/messages`)).body;
  expect(messages.map((m: any) => m.text)).toEqual(["check the school portal", "Asha, shall I sign in?", "ok: check the school portal"]);
  expect(messages[1].ask).toMatchObject({ choices: ["yes", "no"], state: "open" });
});
