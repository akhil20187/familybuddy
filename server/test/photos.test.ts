// Profile photos: the admin can set anyone's (grown-ups and kids), others only their own.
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

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);

function upload(who: { cookie: string }, key: string, bytes: Uint8Array<ArrayBuffer>, type = "image/png", name = "me.png") {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  return server.app.request(`/api/photos/${encodeURIComponent(key)}`, {
    method: "POST",
    body: form,
    headers: { cookie: who.cookie, origin: "http://localhost:8081", "x-forwarded-for": "10.7.7.7" },
  });
}
const get = (who: { cookie: string }, key: string) =>
  server.app.request(`/api/photos/${encodeURIComponent(key)}`, { headers: { cookie: who.cookie } });

test("the admin sets a kid's photo; everyone signed in can see it and the list says it exists", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const res = await upload(admin, "person:k1", PNG);
  expect(res.status).toBe(200);
  const seen = await get(asha, "person:k1");
  expect(seen.status).toBe(200);
  expect(seen.headers.get("content-type")).toBe("image/png");
  expect(seen.headers.get("x-content-type-options")).toBe("nosniff");
  expect(new Uint8Array(await seen.arrayBuffer())).toEqual(PNG);
  const list = await asha.call("GET", "/api/photos");
  expect(Object.keys(list.body)).toEqual(["person:k1"]);
});

test("a grown-up can set their own photo but not someone else's or a kid's", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const me = (await asha.call("GET", "/api/me")).body;
  expect((await upload(asha, `user:${me.id}`, JPEG, "image/jpeg", "me.jpg")).status).toBe(200);
  expect((await upload(asha, "person:k1", PNG)).status).toBe(403);
  const adminMe = (await admin.call("GET", "/api/me")).body;
  expect((await upload(asha, `user:${adminMe.id}`, PNG)).status).toBe(403);
});

test("only real pictures are kept: other files are refused even if they claim to be images", async () => {
  const admin = await signInAdmin(server);
  const res = await upload(admin, "person:k1", new Uint8Array(new TextEncoder().encode("<script>alert(1)</script>")), "image/png");
  expect(res.status).toBe(422);
  expect((await admin.call("GET", "/api/photos")).body).toEqual({});
});

test("a photo can be removed, and odd keys are refused", async () => {
  const admin = await signInAdmin(server);
  await upload(admin, "person:k1", PNG);
  expect((await admin.call("POST", "/api/photos/person%3Ak1/remove")).status).toBe(200);
  expect((await get(admin, "person:k1")).status).toBe(404);
  expect((await upload(admin, "../etc", PNG)).status).toBe(400);
});

test("signed-out people can't see photos", async () => {
  const admin = await signInAdmin(server);
  await upload(admin, "person:k1", PNG);
  expect((await get(client(server), "person:k1")).status).toBe(401);
});
