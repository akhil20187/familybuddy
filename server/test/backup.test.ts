// Backup: the admin downloads everything in one file, and can put it back here or on another server.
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

const PDF = new TextEncoder().encode("%PDF-1.7 pretend passport");
const headers = (who: { cookie: string }) => ({ cookie: who.cookie, origin: "http://localhost:8081", "x-forwarded-for": "10.9.9.9" });

async function download(who: { cookie: string }) {
  return server.app.request("/api/backup", { headers: headers(who) });
}

async function backupOf(who: { cookie: string }) {
  const res = await download(who);
  expect(res.status).toBe(200);
  return Buffer.from(await res.arrayBuffer());
}

async function restore(who: { cookie: string }, file: Buffer) {
  const res = await server.app.request("/api/backup/restore", {
    method: "POST",
    headers: { ...headers(who), "content-type": "application/gzip" },
    body: new Uint8Array(file),
  });
  return { status: res.status, body: (await res.json()) as any };
}

/** A family with a bit of everything: a grown-up, chats, a paper, an AI key and a saved login. */
async function family() {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const chat = (await asha.call("POST", "/api/chats")).body;
  await asha.call("POST", `/api/chats/${chat.id}/messages`, { text: "add milk to groceries" });
  const form = new FormData();
  form.append("file", new Blob([PDF], { type: "application/pdf" }), "passport.pdf");
  form.append("title", "Aarav's passport");
  expect((await server.app.request("/api/papers", { method: "POST", body: form, headers: headers(admin) })).status).toBe(201);
  expect((await admin.call("PUT", "/api/ai", { provider: "claude", model: "claude-sonnet", key: "sk-ant-secret-1234" })).status).toBe(200);
  expect((await admin.call("POST", "/api/logins", { name: "School portal", url: "https://portal.example", username: "a@b.c", password: "S3cret" })).status).toBe(201);
  return { admin, asha, chat };
}

test("the backup file holds the family's tables and Buddy's part, but nobody's sign-in", async () => {
  const { admin } = await family();
  const files = readTar(gunzipSync(await backupOf(admin)));
  expect(files.get("README.txt")!.toString()).toContain("Family Buddy backup");
  const manifest = JSON.parse(files.get("backup.json")!.toString());
  expect(manifest).toMatchObject({ kind: "family-buddy-backup", format: 1 });
  expect(manifest.tables.user.rows).toBe(2);
  expect(manifest.tables.messages.rows).toBe(2);
  expect(manifest.tables.papers.rows).toBe(1);
  // Who is signed in where is never in a backup.
  expect(manifest.tables.session).toBeUndefined();
  expect(files.get("buddy.tar.gz")!.toString()).toBe("buddy's lists and notes");
  const users = files.get("server/user/00001.jsonl")!.toString();
  expect(users).toContain('"username":"asha"');
  // Saved AI keys and website logins stay scrambled in the file.
  const all = [...files.values()].map((f) => f.toString()).join("");
  expect(all).not.toContain("sk-ant-secret-1234");
  expect(all).not.toContain("S3cret");
});

test("restoring puts everything back as it was, and everyone signs in again", async () => {
  const { admin, asha, chat } = await family();
  const file = await backupOf(admin);
  const before = (await asha.call("GET", `/api/chats/${chat.id}/messages`)).body;

  // Things change after the backup...
  await asha.call("POST", `/api/chats/${chat.id}/messages`, { text: "and eggs" });
  await joinAs(server, admin, "ravi", "Ravi");
  // ...then it's restored.
  const res = await restore(admin, file);
  expect(res).toMatchObject({ status: 200, body: { ok: true, keysReadable: true } });
  expect(bot.restored.at(-1)!.toString()).toBe("buddy's lists and notes");

  // Everyone was signed out, and signs in with their own password again.
  expect((await admin.call("GET", "/api/me")).status).toBe(401);
  const back = await signInAdmin(server);
  const ashaAgain = client(server);
  expect((await ashaAgain.call("POST", "/api/auth/sign-in/username", { username: "asha", password: "member-pass-1" })).status).toBe(200);
  expect((await ashaAgain.call("GET", `/api/chats/${chat.id}/messages`)).body).toEqual(before);
  expect((await back.call("GET", "/api/family")).body.map((p: any) => p.username).sort()).toEqual(["admin", "asha"]);
  expect((await back.call("GET", "/api/papers")).body).toEqual([expect.objectContaining({ title: "Aarav's passport" })]);
  expect((await back.call("GET", "/api/ai")).body.keys.claude).toBe("…1234");

  // New things carry on numbering after the restored ones.
  const next = await ashaAgain.call("POST", `/api/chats/${chat.id}/messages`, { text: "and bread" });
  expect(next.status).toBe(201);
  expect(next.body.mine.id).toBeGreaterThan(Math.max(...before.map((m: any) => m.id)));
});

test("moving to another server: its own admin can sign in, and a different DATA_KEY is pointed out", async () => {
  const { admin } = await family();
  const file = await backupOf(admin);
  await server.close();
  server = await freshServer(bot, { adminUsername: "boss", adminPassword: "boss-password-1", dataKey: "b".repeat(64) });
  const boss = client(server);
  await boss.call("POST", "/api/auth/sign-in/username", { username: "boss", password: "boss-password-1" });

  const res = await restore(boss, file);
  expect(res).toMatchObject({ status: 200, body: { ok: true, keysReadable: false } });
  const bossAgain = client(server);
  expect((await bossAgain.call("POST", "/api/auth/sign-in/username", { username: "boss", password: "boss-password-1" })).status).toBe(200);
  expect((await bossAgain.call("GET", "/api/me")).body.role).toBe("admin");
  expect((await bossAgain.call("GET", "/api/family")).body.map((p: any) => p.username).sort()).toEqual(["admin", "asha", "boss"]);
  expect((await bossAgain.call("GET", "/api/ai")).body.keys.claude).toBe("saved (can't be read with this DATA_KEY)");
});

test("only the family admin can download or restore", async () => {
  const { admin, asha } = await family();
  const file = await backupOf(admin);
  expect((await download(asha)).status).toBe(403);
  expect((await restore(asha, file)).status).toBe(403);
  expect((await download({ cookie: "" })).status).toBe(401);
  expect((await restore({ cookie: "" }, file)).status).toBe(401);
});

test("if Buddy can't take its part, nothing is restored", async () => {
  const { admin } = await family();
  const file = await backupOf(admin);
  await joinAs(server, admin, "ravi", "Ravi");
  bot.options.backupFails = { status: 400, error: "Buddy's part of the backup is damaged." };
  const res = await restore(admin, file);
  expect(res.status).toBe(502);
  expect(res.body.error).toBe("Buddy's part of the backup is damaged. Nothing was restored.");
  // Still signed in, and the newer things are still here.
  expect((await admin.call("GET", "/api/family")).body.map((p: any) => p.username)).toContain("ravi");
});

test("if Buddy can't pack its part, the download says so instead of giving half a backup", async () => {
  const { admin } = await family();
  bot.options.backupFails = { status: 500, error: "boom" };
  const res = await download(admin);
  expect(res.status).toBe(502);
  expect(((await res.json()) as any).error).toContain("Buddy couldn't pack");
});

test("a file that isn't a backup, or is damaged, changes nothing", async () => {
  const { admin } = await family();
  const file = await backupOf(admin);
  for (const bad of [Buffer.from("hello"), gzipSync("hello"), file.subarray(0, file.length / 2), gzipSync(tarOf([["backup.json", Buffer.from("{}")]]))]) {
    const res = await restore(admin, bad);
    expect(res.status).toBe(422);
    expect(res.body.error).toContain("isn't a Family Buddy backup");
  }
  expect((await restore(admin, Buffer.alloc(0))).status).toBe(400);
  expect((await admin.call("GET", "/api/family")).body).toHaveLength(2);
  expect(bot.restored).toHaveLength(0);
});

/** The backup's files, changed by `change`, packed again. */
function reworked(file: Buffer, change: (files: Map<string, Buffer>, manifest: any) => void) {
  const files = readTar(gunzipSync(file));
  const manifest = JSON.parse(files.get("backup.json")!.toString());
  change(files, manifest);
  files.set("backup.json", Buffer.from(JSON.stringify(manifest)));
  return gzipSync(tarOf([...files]));
}

test("a backup from a newer Family Buddy is refused; one from an older one fills in what's new", async () => {
  const { admin, chat, asha } = await family();
  const file = await backupOf(admin);

  const newer = reworked(file, (_files, manifest) => manifest.tables.messages.columns.push("mood"));
  const refused = await restore(admin, newer);
  expect(refused.status).toBe(422);
  expect(refused.body.error).toContain("newer Family Buddy");

  // An older Family Buddy didn't have "file_removed" on messages yet.
  const older = reworked(file, (files, manifest) => {
    manifest.tables.messages.columns = manifest.tables.messages.columns.filter((c: string) => c !== "file_removed");
    const rows = files.get("server/messages/00001.jsonl")!.toString().trim().split("\n").map((l) => JSON.parse(l));
    files.set("server/messages/00001.jsonl", Buffer.from(rows.map(({ file_removed, ...rest }) => JSON.stringify(rest)).join("\n")));
  });
  expect((await restore(admin, older)).status).toBe(200);
  void asha;
  const { rows } = await server.pool.query(`SELECT file_removed FROM messages WHERE thread_id = $1`, [chat.id]);
  expect(rows).toEqual([{ file_removed: false }, { file_removed: false }]);

  // A computer that unzipped the download by itself leaves a plain .tar: that works too.
  expect((await restore(await signInAdmin(server), gunzipSync(file))).status).toBe(200);
});
