// Shared setup for the server's checks: a test database, a pretend Buddy, and a signed-in client.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createServer, type Server } from "../src/app.js";
import type { Config } from "../src/config.js";

export type FakeBot = {
  url: string;
  outbox: { id: number; chat_id: string; text: string; at: string }[];
  received: { chat_id: string; name: string; user_id: string; text: string }[];
  /** How long the pretend Buddy takes to answer. */
  options: { delayMs: number };
  close: () => Promise<void>;
};

/** A pretend bot door: replies "ok: <text>" and serves whatever is put in its outbox. */
export async function startFakeBot(secret = "worker-secret"): Promise<FakeBot> {
  const bot: Omit<FakeBot, "url" | "close"> = { outbox: [], received: [], options: { delayMs: 0 } };
  let nextId = 1000;
  const server = http.createServer((req, res) => {
    if (req.headers["x-worker-secret"] !== secret) {
      res.writeHead(401).end("{}");
      return;
    }
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "GET" && url.pathname === "/outbox") {
      const after = Number(url.searchParams.get("after") ?? 0);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ items: bot.outbox.filter((i) => i.id > after) }));
      return;
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const msg = JSON.parse(body);
      bot.received.push(msg);
      // Like the real door, the reply also waits in the outbox.
      const reply = "ok: " + msg.text;
      const outbox_id = nextId++;
      setTimeout(() => {
        bot.outbox.push({ id: outbox_id, chat_id: msg.chat_id, text: reply, at: "x" });
        if (res.destroyed) return;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ reply, outbox_id }));
      }, bot.options.delayMs);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    ...bot,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

export function testConfig(botUrl: string): Config {
  return {
    databaseUrl: process.env.TEST_DATABASE_URL ?? "postgres://localhost/familybuddy_test",
    adminUsername: "admin",
    adminPassword: "admin-password-1",
    authSecret: "test-auth-secret-that-is-long-enough-123",
    botUrl,
    workerSecret: "worker-secret",
    appOrigin: "http://localhost:8081",
    publicUrl: "http://localhost:3000",
    port: 3000,
    botTimeoutMs: 2000,
    appDist: undefined,
  };
}

/** A fresh server on an empty test database. */
export async function freshServer(bot: FakeBot, overrides: Partial<Config> = {}): Promise<Server> {
  const server = await createServer({ ...testConfig(bot.url), ...overrides }, { wipe: true });
  return server;
}

/** A tiny client that keeps the session cookie, like a browser would. */
export function client(server: Server) {
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await server.app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:8081",
        ...(cookie ? { cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, body: json, setCookie: set };
  };
  return { call, get cookie() { return cookie; } };
}

export async function signInAdmin(server: Server) {
  const c = client(server);
  const r = await c.call("POST", "/api/auth/sign-in/username", { username: "admin", password: "admin-password-1" });
  if (r.status !== 200) throw new Error("admin sign-in failed: " + r.status + " " + JSON.stringify(r.body));
  return c;
}

export async function joinAs(server: Server, admin: ReturnType<typeof client>, username: string, name = username) {
  const invite = await admin.call("POST", "/api/invites");
  const c = client(server);
  const r = await c.call("POST", "/api/join", { code: invite.body.code, name, username, password: "member-pass-1" });
  if (r.status !== 201) throw new Error("join failed: " + r.status + " " + JSON.stringify(r.body));
  return c;
}
