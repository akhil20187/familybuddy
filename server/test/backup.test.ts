// Backup: the admin downloads everything in one file, can erase everything, and can import a
// backup into an empty Family Buddy (a new server, or this one after erasing).
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { readTar, tarOf } from "../src/backup.js";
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

const PDF = Buffer.concat([Buffer.from("%PDF-1.7 pretend passport "), Buffer.from(Array.from({ length: 3000 }, (_, i) => i % 256))]);
const headers = (who: { cookie: string }) => ({ cookie: who.cookie, origin: "http://localhost:8081", "x-forwarded-for": "10.9.9.9" });
type Who = { cookie: string; call: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }> };

async function download(who: { cookie: string }) {
  return server.app.request("/api/backup", { headers: headers(who) });
}

async function backupOf(who: { cookie: string }) {
  const res = await download(who);
  expect(res.status).toBe(200);
  return Buffer.from(await res.arrayBuffer());
}

/** Upload a backup in small pieces, like a slow phone connection, so the server reads it as it arrives. */
async function importFile(who: { cookie: string }, file: Buffer) {
  const piece = 777;
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= file.length) return controller.close();
      controller.enqueue(new Uint8Array(file.subarray(at, at + piece)));
      at += piece;
    },
  });
  const res = await server.app.request("/api/backup/import", {
    method: "POST",
    headers: { ...headers(who), "content-type": "application/gzip" },
    body,
    duplex: "half",
  } as RequestInit);
  return { status: res.status, body: (await res.json()) as any };
}

const erase = (who: Who, confirm = "ERASE") => who.call("POST", "/api/backup/erase", { confirm });

/** A family with a bit of everything: a grown-up, a chat, a paper, a list, an AI key and a saved login. */
async function family() {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const chat = (await asha.call("POST", "/api/chats")).body;
  await asha.call("POST", `/api/chats/${chat.id}/messages`, { text: "add milk to groceries" });
  await asha.call("POST", "/api/lists/groceries/items", { text: "milk" });
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(PDF)], { type: "application/pdf" }), "passport.pdf");
  form.append("title", "Aarav's passport");
  expect((await server.app.request("/api/papers", { method: "POST", body: form, headers: headers(admin) })).status).toBe(201);
  expect((await admin.call("PUT", "/api/ai", { provider: "claude", model: "claude-sonnet", key: "sk-ant-secret-1234" })).status).toBe(200);
  expect((await admin.call("POST", "/api/logins", { name: "School portal", url: "https://portal.example", username: "a@b.c", password: "S3cret" })).status).toBe(201);
  return { admin, asha, chat };
}

test("the backup file says what's in it first, holds the family and Buddy's part, but nobody's sign-in", async () => {
  const { admin } = await family();
  const tar = gunzipSync(await backupOf(admin));
  const files = readTar(tar);
  expect([...files.keys()].slice(0, 2)).toEqual(["README.txt", "backup.json"]);
  expect(files.get("README.txt")!.toString()).toContain("Family Buddy backup");
  const manifest = JSON.parse(files.get("backup.json")!.toString());
  expect(manifest).toMatchObject({ kind: "family-buddy-backup", format: 1, summary: { grownUps: 2, messages: 2, papers: 1, photos: 0 } });
  expect(manifest.tables.session).toBeUndefined();
  // Each table comes after the tables it points to, so an import can add them in this order.
  const order = [...files.keys()].filter((n) => n.startsWith("server/")).map((n) => n.split("/")[1]);
  expect(order.indexOf("user")).toBeLessThan(order.indexOf("account"));
  expect(order.indexOf("threads")).toBeLessThan(order.indexOf("messages"));
  expect(files.get("buddy.tar.gz")!.toString()).toBe("buddy's lists and notes");
  // Saved AI keys and website logins stay scrambled in the file.
  const all = [...files.values()].map((f) => f.toString()).join("");
  expect(all).not.toContain("sk-ant-secret-1234");
  expect(all).not.toContain("S3cret");
});

test("the Backup screen knows when this Family Buddy is empty, and when it was last downloaded", async () => {
  const admin = await signInAdmin(server);
  expect((await admin.call("GET", "/api/backup/status")).body).toEqual({ empty: true, lastDownloaded: null });
  await admin.call("POST", "/api/lists/groceries/items", { text: "milk" });
  expect((await admin.call("GET", "/api/backup/status")).body.empty).toBe(false);
  await backupOf(admin);
  await new Promise((r) => setTimeout(r, 50));
  expect((await admin.call("GET", "/api/backup/status")).body.lastDownloaded).toMatch(/^\d{4}-\d{2}-\d{2}T/);
});

test("erasing everything keeps only the admin (still signed in) and this server's AI choice", async () => {
  const { admin, asha } = await family();
  expect((await erase(admin, "erase")).status).toBe(400);
  expect((await erase(admin)).body).toEqual({ ok: true });

  expect((await admin.call("GET", "/api/me")).status).toBe(200);
  expect((await admin.call("GET", "/api/family")).body.map((p: any) => p.username)).toEqual(["admin"]);
  expect((await admin.call("GET", "/api/papers")).body).toEqual([]);
  expect((await admin.call("GET", "/api/logins")).body).toEqual([]);
  expect((await admin.call("GET", "/api/chats")).body).toEqual([]);
  expect(bot.lists).toEqual({});
  expect((await admin.call("GET", "/api/ai")).body.keys.claude).toBe("…1234");
  expect((await asha.call("GET", "/api/me")).status).toBe(401);
  const ashaAgain = client(server);
  expect((await ashaAgain.call("POST", "/api/auth/sign-in/username", { username: "asha", password: "member-pass-1" })).status).not.toBe(200);
  expect((await admin.call("GET", "/api/backup/status")).body.empty).toBe(true);
});

test("a backup is only imported into an empty Family Buddy", async () => {
  const { admin } = await family();
  const file = await backupOf(admin);
  const res = await importFile(admin, file);
  expect(res.status).toBe(409);
  expect(res.body.error).toContain("Erase everything first");
  expect(bot.imported).toHaveLength(0);
});

test("erase, then import: everything is back as it was, and everyone signs in again", async () => {
  const { admin, asha, chat } = await family();
  const file = await backupOf(admin);
  const before = (await asha.call("GET", `/api/chats/${chat.id}/messages`)).body;
  const paper = (await admin.call("GET", "/api/papers")).body[0];
  await erase(admin);

  const res = await importFile(admin, file);
  expect(res).toMatchObject({ status: 200, body: { ok: true, keysReadable: true } });
  expect(bot.imported.at(-1)!.toString()).toBe("buddy's lists and notes");
  expect(bot.lists.groceries.map((i) => i.name)).toEqual(["milk"]);

  // Everyone signs in again with their own password.
  expect((await admin.call("GET", "/api/me")).status).toBe(401);
  const back = await signInAdmin(server);
  const ashaAgain = client(server);
  expect((await ashaAgain.call("POST", "/api/auth/sign-in/username", { username: "asha", password: "member-pass-1" })).status).toBe(200);
  expect((await ashaAgain.call("GET", `/api/chats/${chat.id}/messages`)).body).toEqual(before);
  expect((await back.call("GET", "/api/family")).body.map((p: any) => p.username).sort()).toEqual(["admin", "asha"]);
  // The paper's file comes back byte for byte.
  const opened = await server.app.request(`/api/papers/${paper.id}/file`, { headers: headers(back) });
  expect(Buffer.from(await opened.arrayBuffer()).equals(PDF)).toBe(true);
  expect((await back.call("GET", "/api/ai")).body.keys.claude).toBe("…1234");

  // New things carry on numbering after the imported ones.
  const next = await ashaAgain.call("POST", `/api/chats/${chat.id}/messages`, { text: "and bread" });
  expect(next.status).toBe(201);
  expect(next.body.mine.id).toBeGreaterThan(Math.max(...before.map((m: any) => m.id)));
});

test("a reminder Buddy had waiting when the backup was made arrives once after importing", async () => {
  const { admin, asha } = await family();
  const ashaId = (await asha.call("GET", "/api/me")).body.id;
  bot.outbox.push({ id: 900, chat_id: `app:${ashaId}`, text: "Dentist at 4", at: "x", kind: "reminder" });
  const file = await backupOf(admin);
  await erase(admin);
  expect((await importFile(admin, file)).status).toBe(200);
  await server.pollOutbox();
  await server.pollOutbox();
  const { rows } = await server.pool.query(`SELECT count(*)::int AS n FROM messages WHERE text = 'Dentist at 4'`);
  expect(rows[0].n).toBe(1);
});

test("moving to another server: its admin can sign in, and its own readable AI key is kept", async () => {
  const { admin } = await family();
  const file = await backupOf(admin);
  await server.close();
  for (const name of Object.keys(bot.lists)) delete bot.lists[name];
  server = await freshServer(bot, { adminUsername: "boss", adminPassword: "boss-password-1", dataKey: "b".repeat(64) });
  const boss = client(server);
  await boss.call("POST", "/api/auth/sign-in/username", { username: "boss", password: "boss-password-1" });
  await boss.call("PUT", "/api/ai", { provider: "claude", model: "claude-sonnet", key: "sk-ant-boss-9999" });
  expect((await boss.call("GET", "/api/backup/status")).body.empty).toBe(true);

  const res = await importFile(boss, file);
  // The saved website login was scrambled with the old DATA_KEY, so it needs typing again.
  expect(res).toMatchObject({ status: 200, body: { ok: true, keysReadable: false } });
  const bossAgain = client(server);
  expect((await bossAgain.call("POST", "/api/auth/sign-in/username", { username: "boss", password: "boss-password-1" })).status).toBe(200);
  expect((await bossAgain.call("GET", "/api/me")).body.role).toBe("admin");
  expect((await bossAgain.call("GET", "/api/family")).body.map((p: any) => p.username).sort()).toEqual(["admin", "asha", "boss"]);
  expect((await bossAgain.call("GET", "/api/ai")).body.keys.claude).toBe("…9999");
});

test("only the family admin can see, download, erase or import", async () => {
  const { admin, asha } = await family();
  const file = await backupOf(admin);
  expect((await asha.call("GET", "/api/backup/status")).status).toBe(403);
  expect((await download(asha)).status).toBe(403);
  expect((await erase(asha)).status).toBe(403);
  expect((await importFile(asha, file)).status).toBe(403);
  expect((await download({ cookie: "" })).status).toBe(401);
  expect((await importFile({ cookie: "" }, file)).status).toBe(401);
  expect((await admin.call("GET", "/api/family")).body).toHaveLength(2);
});

test("if Buddy can't take its part, nothing is imported or erased, and it can be tried again", async () => {
  const { admin } = await family();
  const file = await backupOf(admin);
  bot.options.backupFails = { status: 500, error: "Buddy couldn't put its files in place." };
  expect((await erase(admin)).status).toBe(502);
  expect((await admin.call("GET", "/api/family")).body).toHaveLength(2);
  bot.options.backupFails = undefined;
  await erase(admin);

  bot.options.backupFails = { status: 400, error: "Buddy's part of the backup is damaged." };
  const res = await importFile(admin, file);
  expect(res.status).toBe(502);
  expect(res.body.error).toBe("Buddy's part of the backup is damaged. Nothing was imported.");
  // Still signed in and still empty, so it can be tried again.
  expect((await admin.call("GET", "/api/family")).body.map((p: any) => p.username)).toEqual(["admin"]);
  bot.options.backupFails = undefined;
  expect((await importFile(admin, file)).status).toBe(200);
});

test("if Buddy can't pack its part, the download says so instead of giving half a backup", async () => {
  const { admin } = await family();
  bot.options.backupFails = { status: 500, error: "boom" };
  const res = await download(admin);
  expect(res.status).toBe(502);
  expect(((await res.json()) as any).error).toContain("Buddy couldn't pack");
});

test("a file that isn't a backup, is cut off or damaged, changes nothing", async () => {
  const { admin } = await family();
  const file = await backupOf(admin);
  await erase(admin);
  const bad = [
    Buffer.from("hello"),
    gzipSync("hello"),
    file.subarray(0, Math.floor(file.length / 2)),
    gzipSync(tarOf([["backup.json", Buffer.from("{}")]])),
    gzipSync(tarOf([["server/user/00001.jsonl", Buffer.from("{}")]])),
  ];
  for (const f of bad) {
    const res = await importFile(admin, f);
    expect(res.status).toBe(422);
    expect(res.body.error).toContain("isn't a Family Buddy backup");
  }
  expect((await admin.call("GET", "/api/family")).body.map((p: any) => p.username)).toEqual(["admin"]);
  expect(bot.imported).toHaveLength(0);
});

/** The backup's files, changed by `change`, packed again (in the same order). */
function reworked(file: Buffer, change: (files: Map<string, Buffer>, manifest: any) => void) {
  const files = readTar(gunzipSync(file));
  const manifest = JSON.parse(files.get("backup.json")!.toString());
  change(files, manifest);
  files.set("backup.json", Buffer.from(JSON.stringify(manifest)));
  return gzipSync(tarOf([...files]));
}

test("a backup from a newer Family Buddy is refused; an older one fills in what's new; an unzipped one works", async () => {
  const { admin, chat } = await family();
  const file = await backupOf(admin);
  await erase(admin);

  const newer = reworked(file, (_files, manifest) => manifest.tables.messages.columns.push("mood"));
  const refused = await importFile(admin, newer);
  expect(refused.status).toBe(422);
  expect(refused.body.error).toContain("newer Family Buddy");

  // An older Family Buddy didn't have "file_removed" on messages yet.
  const older = reworked(file, (files, manifest) => {
    manifest.tables.messages.columns = manifest.tables.messages.columns.filter((c: string) => c !== "file_removed");
    const rows = files.get("server/messages/00001.jsonl")!.toString().trim().split("\n").map((l) => JSON.parse(l));
    files.set("server/messages/00001.jsonl", Buffer.from(rows.map(({ file_removed, ...rest }) => JSON.stringify(rest)).join("\n")));
  });
  expect((await importFile(admin, older)).status).toBe(200);
  const { rows } = await server.pool.query(`SELECT file_removed FROM messages WHERE thread_id = $1`, [chat.id]);
  expect(rows).toEqual([{ file_removed: false }, { file_removed: false }]);

  // A computer that unzipped the download by itself leaves a plain .tar: that works too.
  const again = await signInAdmin(server);
  await erase(again);
  expect((await importFile(again, gunzipSync(file))).status).toBe(200);
});

test("chats wait while everything is erased: one being answered finishes first, new ones are turned away", async () => {
  const { admin, asha, chat } = await family();
  bot.options.delayMs = 400;
  const answering = asha.call("POST", `/api/chats/${chat.id}/messages`, { text: "what's for dinner?" });
  await new Promise((r) => setTimeout(r, 50));
  const erasing = erase(admin);
  await new Promise((r) => setTimeout(r, 50));
  const late = await asha.call("POST", `/api/chats/${chat.id}/messages`, { text: "hello?" });
  expect(late.status).toBe(503);
  expect((await answering).status).toBe(201);
  expect((await erasing).status).toBe(200);
  // Nothing from before the erase is left behind.
  const { rows } = await server.pool.query(`SELECT count(*)::int AS n FROM messages`);
  expect(rows[0].n).toBe(0);
});
