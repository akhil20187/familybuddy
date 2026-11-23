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
  /** The pretend Buddy's lists: list name -> items. */
  lists: Record<string, { name: string; by: string | null; added: string; done?: { by: string | null; at: string } | null; archived?: string | null }[]>;
  /** Names of archived lists. */
  archivedLists: string[];
  notes: string[];
  /** Every AI setting the server sent, newest last. */
  ai: any[];
  close: () => Promise<void>;
};

/** A pretend bot door: replies "ok: <text>" and serves whatever is put in its outbox. */
export async function startFakeBot(secret = "worker-secret"): Promise<FakeBot> {
  const bot: Omit<FakeBot, "url" | "close"> = {
    outbox: [], received: [], options: { delayMs: 0 }, lists: {}, notes: [], ai: [], archivedLists: [],
  };
  let nextId = 1000;
  const send = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/health") return send(res, 200, { ok: true, ai_version: bot.ai.at(-1)?.version ?? null });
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
    if (req.method === "GET" && url.pathname === "/lists") {
      return send(res, 200, {
        lists: Object.entries(bot.lists).map(([name, items]) => ({
          name,
          count: items.filter((i) => !i.done && !i.archived).length,
          done: items.filter((i) => i.done && !i.archived).length,
          archived: bot.archivedLists.includes(name),
        })),
      });
    }
    if (req.method === "GET" && url.pathname.startsWith("/lists/")) {
      const name = decodeURIComponent(url.pathname.slice(7)).toLowerCase();
      return send(res, 200, { name, items: bot.lists[name] ?? [] });
    }
    if (req.method === "GET" && url.pathname === "/notes") return send(res, 200, { notes: bot.notes });
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const change = /^\/lists\/([^/]+)\/(add|remove|tick|untick|archive-done|clear|archive|unarchive)$/.exec(url.pathname);
      if (req.method === "POST" && change) {
        const name = decodeURIComponent(change[1]).toLowerCase();
        const { items = [], by } = JSON.parse(body || "{}");
        const names = items.map((i: string) => i.toLowerCase());
        const list = (bot.lists[name] ??= []);
        const how = change[2];
        if (how === "add") for (const i of names) list.push({ name: i, by: by ?? null, added: "2026-11-23" });
        if (how === "remove") bot.lists[name] = list.filter((x) => !names.includes(x.name));
        if (how === "tick") for (const x of list) if (names.includes(x.name)) x.done = { by: by ?? null, at: "2026-11-23T10:00" };
        if (how === "untick") for (const x of list) if (names.includes(x.name)) x.done = null;
        if (how === "archive-done") for (const x of list) if (x.done) x.archived = "2026-11-23T10:00";
        if (how === "clear") for (const x of list) x.archived = "2026-11-23T10:00";
        if (how === "archive") bot.archivedLists.push(name);
        if (how === "unarchive") bot.archivedLists = bot.archivedLists.filter((n) => n !== name);
      }
      const edit = /^\/lists\/([^/]+)\/edit$/.exec(url.pathname);
      if (req.method === "POST" && edit) {
        const name = decodeURIComponent(edit[1]).toLowerCase();
        const { item, text } = JSON.parse(body || "{}");
        const list = bot.lists[name] ?? [];
        const newName = String(text).split(",")[0].trim().toLowerCase();
        if (list.some((x) => x.name === newName && x.name !== item)) return send(res, 409, { error: newName + " is already on the list" });
        for (const x of list) if (x.name === item) x.name = newName;
        return send(res, 200, { ok: true });
        return send(res, 200, { ok: true });
      }
      if (req.method === "PUT" && url.pathname === "/ai") {
        bot.ai.push(JSON.parse(body));
        return send(res, 200, { ok: true });
      }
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
    dataKey: "a".repeat(64),
  };
}

/** A fresh server on an empty test database. */
export async function freshServer(bot: FakeBot, overrides: Partial<Config> = {}): Promise<Server> {
  const server = await createServer({ ...testConfig(bot.url), ...overrides }, { wipe: true });
  return server;
}

/** A tiny client that keeps the session cookie, like a browser would. */
let nextAddress = 1;

export function client(server: Server) {
  let cookie = "";
  // Each pretend person has their own internet address, like a real phone, so the
  // sign-in guess limit counts them separately.
  const address = `10.1.${Math.floor(nextAddress / 250)}.${(nextAddress++ % 250) + 1}`;
  const call = async (method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}) => {
    const res = await server.app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:8081",
        ...(cookie ? { cookie } : {}),
        "x-forwarded-for": address,
        ...extraHeaders,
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
