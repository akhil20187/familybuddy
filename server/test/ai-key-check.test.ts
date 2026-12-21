// A new AI key is tried with its service before it's saved, and the app is told simply what went wrong.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { freshServer, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

let bot: FakeBot;
let server: Server;
let service: http.Server;
let tried: { url: string; headers: http.IncomingHttpHeaders; body: any }[];

// A pretend AI service: what it answers depends on the key.
async function startFakeService() {
  tried = [];
  const s = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const key = String(req.headers["x-api-key"] ?? req.headers.authorization ?? "").replace("Bearer ", "");
      tried.push({ url: req.url ?? "", headers: req.headers, body: JSON.parse(body || "{}") });
      const answer = (status: number, json: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json)); };
      if (key.includes("wrong")) return answer(401, { error: { message: "invalid x-api-key" } });
      if (key.includes("google-bad")) return answer(400, { error: { message: "API key not valid. Please pass a valid API key." } });
      if (key.includes("broke")) return answer(400, { error: { message: "Your credit balance is too low to access the API." } });
      if (key.includes("quota")) return answer(429, { error: { code: "insufficient_quota", message: "You exceeded your current quota" } });
      if (key.includes("down")) return answer(503, { error: { message: "overloaded" } });
      if (key.includes("busy")) return answer(429, { error: { message: "rate limited, slow down" } });
      return answer(200, { ok: true });
    });
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return s;
}

beforeEach(async () => {
  bot = await startFakeBot();
  service = await startFakeService();
  const url = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
  server = await freshServer(bot, {
    checkAiKeys: true,
    aiServiceUrls: { claude: `${url}/claude`, openai: `${url}/openai`, google: `${url}/google`, openrouter: `${url}/openrouter`, sarvam: `${url}/sarvam` },
  });
});
afterEach(async () => {
  await server.close();
  await bot.close().catch(() => {});
  await new Promise((r) => service.close(r));
});

const save = (admin: Awaited<ReturnType<typeof signInAdmin>>, provider: string, key: string) =>
  admin.call("PUT", "/api/ai", { provider, model: "", key, file_provider: "same", file_key: "", voice: "browser", voice_key: "", effort: "" });

test("a good key is tried once with the service, then saved", async () => {
  const admin = await signInAdmin(server);
  const res = await save(admin, "claude", "sk-ant-good-1234");
  expect(res.status).toBe(200);
  expect(res.body.keys.claude).toContain("1234");
  expect(tried).toHaveLength(1);
  expect(tried[0].url).toBe("/claude");
  expect(tried[0].body.max_tokens).toBe(1);
});

test("a key the service turns down isn't saved", async () => {
  const admin = await signInAdmin(server);
  const res = await save(admin, "claude", "sk-ant-wrong");
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ error: "Claude didn't accept this key.", problem: "wrong_key" });
  expect((await admin.call("GET", "/api/ai")).body.keys.claude).toBeNull();
  // Google says a bad key with a 400.
  expect((await save(admin, "google", "AIza-google-bad")).body.problem).toBe("wrong_key");
});

test("no credit, the way each service says it", async () => {
  const admin = await signInAdmin(server);
  expect((await save(admin, "claude", "sk-ant-broke")).body).toEqual({ error: "No credit on your Claude account.", problem: "no_credit" });
  expect((await save(admin, "openai", "sk-quota")).body).toEqual({ error: "No credit on your OpenAI account.", problem: "no_credit" });
});

test("a service that's down or can't be reached: try again", async () => {
  const admin = await signInAdmin(server);
  const res = await save(admin, "openrouter", "sk-or-down");
  expect(res.status).toBe(502);
  expect(res.body).toEqual({ error: "Couldn't connect to OpenRouter.", problem: "unreachable" });
  await new Promise((r) => service.close(r));
  expect((await save(admin, "sarvam", "sarvam-fine")).body.problem).toBe("unreachable");
  service = await startFakeService(); // so afterEach can close one
});

test("an unclear answer (busy service) doesn't turn a key away", async () => {
  const admin = await signInAdmin(server);
  expect((await save(admin, "openai", "sk-busy")).status).toBe(200);
});

test("saving other settings without a new key doesn't try the key again", async () => {
  const admin = await signInAdmin(server);
  await save(admin, "claude", "sk-ant-good-1234");
  expect((await save(admin, "claude", "")).status).toBe(200);
  expect(tried).toHaveLength(1);
});
