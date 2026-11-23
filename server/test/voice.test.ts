// The Speak button: with Sarvam chosen and its key saved, what's said is turned into text by Sarvam.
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

function speak(who: { cookie: string }, bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]), type = "audio/webm") {
  const form = new FormData();
  form.append("audio", new Blob([bytes], { type }), "speech.webm");
  return server.app.request("/api/transcribe", {
    method: "POST",
    body: form,
    headers: { cookie: who.cookie, origin: "http://localhost:8081", "x-forwarded-for": "10.6.6.6" },
  });
}

async function chooseSarvam(admin: Awaited<ReturnType<typeof signInAdmin>>) {
  const r = await admin.call("PUT", "/api/ai", { provider: "claude", key: "sk-ant-x", voice: "sarvam", voice_key: "sarvam-test-key" });
  expect(r.status).toBe(200);
}

test("with no Sarvam chosen, the app is told to use the browser's own speech-to-text", async () => {
  const admin = await signInAdmin(server);
  expect((await admin.call("GET", "/api/transcribe")).body).toEqual({ sarvam: false });
  expect((await speak(admin)).status).toBe(409);
});

test("with Sarvam chosen, speech is sent to Sarvam with the saved key and comes back as text", async () => {
  const admin = await signInAdmin(server);
  await chooseSarvam(admin);
  expect((await admin.call("GET", "/api/transcribe")).body).toEqual({ sarvam: true });
  const asha = await joinAs(server, admin, "asha", "Asha");
  const res = await speak(asha);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ text: "add milk to groceries" });
  expect(bot.heard[0].key).toBe("sarvam-test-key");
  expect(bot.heard[0].form).toContain("saaras:v4");
  // Telugu, Hindi and English all come back in English letters ("repu dance class eppudu?").
  expect(bot.heard[0].form).toMatch(/name="mode"\r\n\r\ntranslit/);
  expect(bot.heard[0].form).toContain('name="language_code"');
  // The screen shows the key is saved, never the key itself.
  const ai = (await admin.call("GET", "/api/ai")).body;
  expect(ai.voice).toBe("sarvam");
  expect(JSON.stringify(ai)).not.toContain("sarvam-test-key");
});

test("Sarvam must have a key, and a bad key gives a plain message", async () => {
  const admin = await signInAdmin(server);
  expect((await admin.call("PUT", "/api/ai", { provider: "claude", key: "sk-ant-x", voice: "sarvam" })).status).toBe(400);
  await admin.call("PUT", "/api/ai", { provider: "claude", key: "sk-ant-x", voice: "sarvam", voice_key: "wrong-key" });
  const res = await speak(admin);
  expect(res.status).toBe(502);
  expect((await res.json()).error).toMatch(/Sarvam/);
});

test("only family can use it, and only for audio", async () => {
  const admin = await signInAdmin(server);
  await chooseSarvam(admin);
  expect((await speak(client(server))).status).toBe(401);
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array([1, 2])], { type: "text/html" }), "x.html");
  const res = await server.app.request("/api/transcribe", { method: "POST", body: form, headers: { cookie: admin.cookie } });
  expect(res.status).toBe(400);
});

test("Chrome's recordings (audio/webm;codecs=opus) are sent to Sarvam as plain audio/webm", async () => {
  const admin = await signInAdmin(server);
  await chooseSarvam(admin);
  const res = await speak(admin, undefined, "audio/webm;codecs=opus");
  expect(res.status).toBe(200);
  expect(bot.heard[0].form).toMatch(/Content-Type: audio\/webm\r\n/);
});
