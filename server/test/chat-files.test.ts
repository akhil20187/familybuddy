// Files in chat: Buddy sends a file (or links a Family paper) and only the chat's owner can open it.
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

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
const PDF = new Uint8Array(new TextEncoder().encode("%PDF-1.7 pretend passport"));

async function meAndChat(who: ReturnType<typeof client>) {
  const me = (await who.call("GET", "/api/me")).body;
  const chat = (await who.call("POST", "/api/chats")).body;
  return { id: me.id as string, chat: chat.id as number };
}

function buddySends(id: number, chatId: string, name: string, data: Buffer, mime = "image/png", text = "Here it is") {
  bot.files[id] = { mime, data };
  bot.outbox.push({ id, chat_id: chatId, text, at: "x", file: { name, mime, size: data.length } });
}

const download = (who: { cookie: string }, url: string) => server.app.request(url, { headers: { cookie: who.cookie } });

async function addPaper(who: { cookie: string }, title = "Asha's passport") {
  const form = new FormData();
  form.append("file", new Blob([PDF], { type: "application/pdf" }), "passport.pdf");
  form.append("title", title);
  const res = await server.app.request("/api/papers", {
    method: "POST",
    body: form,
    headers: { cookie: who.cookie, origin: "http://localhost:8081", "x-forwarded-for": "10.8.8.9" },
  });
  return (await res.json()).id as number;
}

test("a file from Buddy's outbox lands in the chat and can be downloaded by its owner", async () => {
  const admin = await signInAdmin(server);
  const { id, chat } = await meAndChat(admin);
  buddySends(41, `app:${id}#${chat}`, "page.png", PNG);
  await server.pollOutbox();
  const messages = (await admin.call("GET", `/api/chats/${chat}/messages`)).body;
  const last = messages.at(-1);
  expect(last).toMatchObject({ sender: "buddy", text: "Here it is", file: { name: "page.png", mime: "image/png", size: PNG.length } });
  const res = await download(admin, last.file.url);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/png");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG);
  expect(bot.filesDone).toEqual([41]); // Buddy is told to forget its copy
});

test("another grown-up cannot download it", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const { id, chat } = await meAndChat(admin);
  buddySends(42, `app:${id}#${chat}`, "page.png", PNG);
  await server.pollOutbox();
  const url = (await admin.call("GET", `/api/chats/${chat}/messages`)).body.at(-1).file.url;
  expect((await download(asha, url)).status).toBe(404);
  expect((await download({ cookie: "" }, url)).status).toBe(401);
});

test("the same outbox item polled twice makes one message and one file", async () => {
  const admin = await signInAdmin(server);
  const { id, chat } = await meAndChat(admin);
  buddySends(43, `app:${id}#${chat}`, "page.png", PNG);
  await server.pollOutbox();
  // Buddy still lists it (e.g. the server restarted before saving its place) and still has the file.
  bot.files[43] = { mime: "image/png", data: PNG };
  await server.pool.query(`UPDATE outbox_cursor SET last_id = 0`);
  await server.pollOutbox();
  const files = (await admin.call("GET", `/api/chats/${chat}/messages`)).body.filter((m: any) => m.file);
  expect(files).toHaveLength(1);
});

test("a file Buddy no longer has is skipped with a plain note and the poll moves on", async () => {
  const admin = await signInAdmin(server);
  const { id, chat } = await meAndChat(admin);
  bot.outbox.push({ id: 44, chat_id: `app:${id}#${chat}`, text: "Here it is", at: "x", file: { name: "gone.png", mime: "image/png", size: 10 } });
  buddySends(45, `app:${id}#${chat}`, "next.png", PNG);
  await server.pollOutbox();
  const messages = (await admin.call("GET", `/api/chats/${chat}/messages`)).body;
  expect(messages.some((m: any) => /couldn't be delivered/.test(m.text) && !m.file)).toBe(true);
  expect(messages.at(-1).file.name).toBe("next.png");
});

test("a file over 25 MB or of an unknown type is refused by the server too", async () => {
  const admin = await signInAdmin(server);
  const { id, chat } = await meAndChat(admin);
  buddySends(46, `app:${id}#${chat}`, "page.pdf", Buffer.from("<html>not a pdf</html>"), "application/pdf");
  buddySends(47, `app:${id}#${chat}`, "huge.png", Buffer.concat([PNG, Buffer.alloc(25_000_001)]));
  await server.pollOutbox();
  const messages = (await admin.call("GET", `/api/chats/${chat}/messages`)).body;
  expect(messages.filter((m: any) => m.file)).toHaveLength(0);
  expect(messages.filter((m: any) => /couldn't be delivered/.test(m.text))).toHaveLength(2);
});

test("a paper sent to a grown-up's chat links to the paper", async () => {
  const admin = await signInAdmin(server);
  const paper = await addPaper(admin);
  const { id, chat } = await meAndChat(admin);
  bot.outbox.push({ id: 48, chat_id: `app:${id}#${chat}`, text: "Your passport", at: "x", paper });
  await server.pollOutbox();
  const last = (await admin.call("GET", `/api/chats/${chat}/messages`)).body.at(-1);
  expect(last.file).toMatchObject({ name: "Asha's passport", mime: "application/pdf" });
  const res = await download(admin, last.file.url);
  expect(res.status).toBe(200);
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
});

test("a paper is never attached in a kid's chat", async () => {
  const admin = await signInAdmin(server);
  const paper = await addPaper(admin);
  bot.people.push({ id: "p1", name: "Aarav", kind: "kid", class_name: "3B", colour: "#2F6DB5" });
  const ipad = await signInAdmin(server);
  await ipad.call("POST", "/api/device");
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  const chat = (await ipad.call("POST", "/api/chats")).body.id;
  bot.outbox.push({ id: 49, chat_id: `app:kid:p1#${chat}`, text: "Here's the passport", at: "x", paper });
  await server.pollOutbox();
  const messages = (await ipad.call("GET", `/api/chats/${chat}/messages`)).body;
  expect(messages.some((m: any) => m.file)).toBe(false);
  expect(messages.at(-1).text).toMatch(/can't share family papers/i);
  const stored = await server.pool.query(`SELECT count(*) FROM messages WHERE paper_id IS NOT NULL`);
  expect(Number(stored.rows[0].count)).toBe(0);
});

test("a removed paper shows as removed and its download is 404", async () => {
  const admin = await signInAdmin(server);
  const paper = await addPaper(admin);
  const { id, chat } = await meAndChat(admin);
  bot.outbox.push({ id: 50, chat_id: `app:${id}#${chat}`, text: "Your passport", at: "x", paper });
  await server.pollOutbox();
  const url = (await admin.call("GET", `/api/chats/${chat}/messages`)).body.at(-1).file.url;
  expect((await admin.call("POST", `/api/papers/${paper}/remove`)).status).toBe(200);
  const last = (await admin.call("GET", `/api/chats/${chat}/messages`)).body.at(-1);
  expect(last.file).toMatchObject({ removed: true });
  expect((await download(admin, url)).status).toBe(404);
});

test("the chat list shows a paperclip and the file name", async () => {
  const admin = await signInAdmin(server);
  const { id, chat } = await meAndChat(admin);
  buddySends(51, `app:${id}#${chat}`, "meals.xlsx", Buffer.from("PK\x03\x04 pretend"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "");
  await server.pollOutbox();
  const list = (await admin.call("GET", "/api/chats")).body;
  expect(list.find((t: any) => t.id === chat).last.text).toBe("📎 meals.xlsx");
});

test("adding, changing or removing a paper hands Buddy the new list (titles only, never the file)", async () => {
  const admin = await signInAdmin(server);
  const paper = await addPaper(admin);
  expect(bot.papers.at(-1).papers).toEqual([{ id: paper, title: "Asha's passport", person: "", expires: null }]);
  expect(JSON.stringify(bot.papers.at(-1))).not.toContain("PDF");
  await admin.call("POST", `/api/papers/${paper}/edit`, { title: "Asha's old passport" });
  expect(bot.papers.at(-1).papers[0].title).toBe("Asha's old passport");
  await admin.call("POST", `/api/papers/${paper}/remove`);
  expect(bot.papers.at(-1).papers).toEqual([]);
});

test("if Buddy restarted and forgot the list, the next poll hands it over again", async () => {
  const admin = await signInAdmin(server);
  await addPaper(admin);
  bot.papers.length = 0; // Buddy forgot
  await server.pollOutbox();
  expect(bot.papers.at(-1).papers).toHaveLength(1);
  const handed = bot.papers.length;
  await server.pollOutbox(); // already up to date: not sent again
  expect(bot.papers.length).toBe(handed);
});

// --- Uploading a file into a chat ---

function uploadTo(who: { cookie: string }, chat: number, bytes: Uint8Array, name: string, type: string, text = "") {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type }), name);
  if (text) form.append("text", text);
  return server.app.request(`/api/chats/${chat}/files`, {
    method: "POST",
    body: form,
    headers: { cookie: who.cookie, origin: "http://localhost:8081", "x-forwarded-for": "10.8.8.10" },
  });
}

test("a grown-up uploads a PDF: it's kept in the chat and Buddy is sent it to read", async () => {
  const admin = await signInAdmin(server);
  const { chat } = await meAndChat(admin);
  const res = await uploadTo(admin, chat, PDF, "notice.pdf", "application/pdf", "what does this say?");
  expect(res.status).toBe(201);
  const sent: any = bot.received.at(-1);
  expect(sent.text).toBe("what does this say?");
  expect(sent.file).toMatchObject({ name: "notice.pdf", mime: "application/pdf" });
  expect(Buffer.from(sent.file.data, "base64")).toEqual(Buffer.from(PDF));
  const mine = (await admin.call("GET", `/api/chats/${chat}/messages`)).body.find((m: any) => m.sender === "me");
  expect(mine).toMatchObject({ text: "what does this say?", file: { name: "notice.pdf", mime: "application/pdf" } });
  expect((await download(admin, mine.file.url)).status).toBe(200);
});

test("a kid can upload too", async () => {
  bot.people.push({ id: "p1", name: "Aarav", kind: "kid", class_name: "3B", colour: "#2F6DB5" });
  const ipad = await signInAdmin(server);
  await ipad.call("POST", "/api/device");
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  const chat = (await ipad.call("POST", "/api/chats")).body.id;
  expect((await uploadTo(ipad, chat, PNG, "drawing.png", "image/png")).status).toBe(201);
  expect((bot.received.at(-1) as any).kid).toBe(true);
});

test("an upload into someone else's chat is refused", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const { chat } = await meAndChat(admin);
  expect((await uploadTo(asha, chat, PDF, "x.pdf", "application/pdf")).status).toBe(404);
});

test("an unknown kind of file is refused", async () => {
  const admin = await signInAdmin(server);
  const { chat } = await meAndChat(admin);
  const res = await uploadTo(admin, chat, new TextEncoder().encode("MZ pretend program"), "game.exe", "application/octet-stream");
  expect(res.status).toBe(422);
});

test("a big file is kept but only named to Buddy, not handed over", async () => {
  const admin = await signInAdmin(server);
  const { chat } = await meAndChat(admin);
  const big = Buffer.concat([Buffer.from(PDF), Buffer.alloc(11_000_000)]);
  expect((await uploadTo(admin, chat, big, "scan.pdf", "application/pdf")).status).toBe(201);
  const sent: any = bot.received.at(-1);
  expect(sent.file).toEqual({ name: "scan.pdf", mime: "application/pdf" });
});

// --- Me → Files: every grown-up sees every family file; a kid sees only their own and can't delete ---

async function aKidOnTheIpad() {
  bot.people.push({ id: "p1", name: "Aarav", kind: "kid", class_name: "3B", colour: "#2F6DB5" });
  const ipad = await signInAdmin(server);
  await ipad.call("POST", "/api/device");
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  const chat = (await ipad.call("POST", "/api/chats")).body.id as number;
  return { ipad, chat };
}

test("a grown-up sees every family file, and a kid sees only their own", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const { chat } = await meAndChat(admin);
  await uploadTo(admin, chat, PDF, "bill.pdf", "application/pdf");
  const kid = await aKidOnTheIpad();
  await uploadTo(kid.ipad, kid.chat, PNG, "drawing.png", "image/png");
  const seen = (await asha.call("GET", "/api/files")).body;
  expect(seen.map((f: any) => [f.name, f.owner]).sort()).toEqual([["bill.pdf", "admin"], ["drawing.png", "Aarav"]].sort());
  const kidSees = (await kid.ipad.call("GET", "/api/files")).body;
  expect(kidSees.map((f: any) => f.name)).toEqual(["drawing.png"]);
  // Another grown-up can open a file from the list, even though it's not their chat.
  const bill = seen.find((f: any) => f.name === "bill.pdf");
  expect((await download(asha, bill.url)).status).toBe(200);
  // A kid can't open someone else's file by its number.
  expect((await download(kid.ipad, bill.url)).status).toBe(404);
});

test("a kid cannot delete, but a grown-up can delete a kid's file and the chat says so", async () => {
  const admin = await signInAdmin(server);
  const kid = await aKidOnTheIpad();
  await uploadTo(kid.ipad, kid.chat, PNG, "drawing.png", "image/png");
  const [file] = (await kid.ipad.call("GET", "/api/files")).body;
  expect((await kid.ipad.call("POST", `/api/files/${file.id}/remove`)).status).toBe(403);
  expect((await admin.call("POST", `/api/files/${file.id}/remove`)).status).toBe(200);
  expect((await admin.call("GET", "/api/files")).body).toEqual([]);
  const mine = (await kid.ipad.call("GET", `/api/chats/${kid.chat}/messages`)).body.find((m: any) => m.sender === "me");
  expect(mine.file).toMatchObject({ removed: true });
  expect((await download(admin, file.url)).status).toBe(404);
});

test("files Buddy sent are listed too, as from Buddy", async () => {
  const admin = await signInAdmin(server);
  const { id, chat } = await meAndChat(admin);
  buddySends(60, `app:${id}#${chat}`, "page.png", PNG);
  await server.pollOutbox();
  const [file] = (await admin.call("GET", "/api/files")).body;
  expect(file).toMatchObject({ name: "page.png", from: "buddy", owner: "admin", mime: "image/png", size: PNG.length, chat });
});

// --- Final review fixes ---

test("papers saved before Buddy knew about papers are handed over on the next poll", async () => {
  const admin = await signInAdmin(server);
  await addPaper(admin);
  // As on a family's server from before this update: no papers version saved yet, Buddy has no list.
  await server.pool.query(`DELETE FROM settings WHERE key = 'papers_version'`);
  bot.papers.length = 0;
  await server.pollOutbox();
  expect(bot.papers.at(-1)?.papers).toHaveLength(1);
});

test("if Buddy can't be reached while fetching a file, it's tried again next poll, not lost", async () => {
  const admin = await signInAdmin(server);
  const { id, chat } = await meAndChat(admin);
  buddySends(70, `app:${id}#${chat}`, "page.png", PNG);
  const real = bot.files[70];
  bot.files[70] = { mime: "image/png", data: PNG, fail: 500 } as any; // a hiccup on Buddy's side
  await server.pollOutbox().catch(() => {});
  let messages = (await admin.call("GET", `/api/chats/${chat}/messages`)).body;
  expect(messages.some((m: any) => /couldn't be delivered/.test(m.text))).toBe(false);
  bot.files[70] = real;
  await server.pollOutbox();
  messages = (await admin.call("GET", `/api/chats/${chat}/messages`)).body;
  expect(messages.at(-1).file.name).toBe("page.png");
});

test("a file the server refuses is still forgotten by Buddy, so it doesn't pile up", async () => {
  const admin = await signInAdmin(server);
  const { id, chat } = await meAndChat(admin);
  buddySends(71, `app:${id}#${chat}`, "page.pdf", Buffer.from("<html>not a pdf</html>"), "application/pdf");
  await server.pollOutbox();
  expect(bot.filesDone).toContain(71);
});

test("a PDF opens in the browser's own viewer; other files keep the strict sandbox", async () => {
  const admin = await signInAdmin(server);
  const { chat } = await meAndChat(admin);
  await uploadTo(admin, chat, PDF, "notice.pdf", "application/pdf");
  await uploadTo(admin, chat, PNG, "photo.png", "image/png");
  const files = (await admin.call("GET", "/api/files")).body;
  const pdf = await download(admin, files.find((f: any) => f.name === "notice.pdf").url);
  const png = await download(admin, files.find((f: any) => f.name === "photo.png").url);
  // Chrome's PDF viewer refuses to show a PDF under a sandbox policy.
  expect(pdf.headers.get("content-security-policy")).toBeNull();
  expect(pdf.headers.get("x-content-type-options")).toBe("nosniff");
  expect(png.headers.get("content-security-policy")).toBe("sandbox");
});
