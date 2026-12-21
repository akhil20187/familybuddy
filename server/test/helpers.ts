// Shared setup for the server's checks: a test database, a pretend Buddy, and a signed-in client.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createServer, type Server } from "../src/app.js";
import type { Config } from "../src/config.js";

export type FakeBot = {
  url: string;
  outbox: { id: number; chat_id: string; text: string; at: string; ask?: string; choices?: string[]; file?: { name: string; mime: string; size: number }; paper?: number; kind?: string; screen?: string }[];
  /** Files waiting in the pretend outbox (by outbox number), and the numbers the server said it has. */
  files: Record<number, { mime: string; data: Buffer }>;
  filesDone: number[];
  /** Taps on Yes / Always allow / No the server passed on. */
  taps: { number: string; choice: string; user_id: string; code?: string }[];
  /** Every list of logins the server handed over (newest last), and Always-allow keys by person. */
  logins: any[];
  /** Every list of papers (titles only) the server handed over, newest last. */
  papers: any[];
  always: Record<string, string[]>;
  received: { chat_id: string; name: string; user_id: string; text: string; thread?: string; kid?: boolean }[];
  /** How long the pretend Buddy takes to answer. */
  options: {
    delayMs: number;
    duringTurn?: (msg: any) => void;
    /** Makes a backup, erase or import fail with this status and message. */
    backupFails?: { status: number; error: string };
  };
  /** The pretend Buddy's lists: list name -> items. */
  lists: Record<string, { name: string; by: string | null; added: string; done?: { by: string | null; at: string } | null; archived?: string | null }[]>;
  /** Private lists: name -> the account ids who see it (others get 404, or 409 when adding). */
  privateLists: Record<string, string[]>;
  /** Every "who can see this" change the server passed on, and every list of accounts handed over. */
  shares: any[];
  accounts: any[];
  /** Every family time zone the server handed over. */
  clocks: string[];
  /** Names of archived lists. */
  archivedLists: string[];
  people: any[];
  events: any[];
  /** What the pretend Buddy "finds" in an uploaded file, and the last upload it was sent. */
  readResult: any[];
  uploads: any[];
  timetables: Record<string, any>;
  /** The pretend menu: { days: {date: day}, votes: {date: {kid: vote}} }. */
  food: { days: Record<string, any>; votes: Record<string, Record<string, string>>; source: string };
  meals: Record<string, any>;
  /** What the pretend Sarvam was sent to transcribe: the key and the form. */
  heard: { key: string; form: string }[];
  facts: any[];
  /** Every AI setting the server sent, newest last. */
  ai: any[];
  /** Buddy's part of a backup (what GET /backup hands over), and every part the server handed back to import. */
  backupPart: Buffer;
  imported: Buffer[];
  close: () => Promise<void>;
};

/** A pretend bot door: replies "ok: <text>" and serves whatever is put in its outbox. */
export async function startFakeBot(secret = "worker-secret"): Promise<FakeBot> {
  const bot: Omit<FakeBot, "url" | "close"> = {
    outbox: [], received: [], privateLists: {}, shares: [], accounts: [], clocks: [], options: { delayMs: 0 }, lists: {}, facts: [], ai: [], archivedLists: [], people: [], events: [], readResult: [], uploads: [], timetables: {}, food: { days: {}, votes: {}, source: "" }, meals: {}, heard: [], taps: [], logins: [], always: {}, files: {}, filesDone: [], papers: [],
    backupPart: Buffer.from("buddy's lists and notes"), imported: [],
  };
  // Like the real outbox, each new number is above every one already in it, given when the
  // message goes in. (Tests that put a message in by hand use numbers like 900.)
  let atBackup: { outbox: FakeBot["outbox"]; lists: FakeBot["lists"] } = { outbox: [], lists: {} };
  const nextId = () => Math.max(0, ...bot.outbox.map((i) => i.id)) + 1;
  const send = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/health") return send(res, 200, { ok: true, ai_version: bot.ai.at(-1)?.version ?? null, logins_version: bot.logins.at(-1)?.version ?? null, papers_version: bot.papers.at(-1)?.version ?? null });
    // (The pretend Sarvam at /speech-to-text checks its own key instead of Buddy's secret.)
    if (path !== "/speech-to-text" && req.headers["x-worker-secret"] !== secret) {
      res.writeHead(401).end("{}");
      return;
    }
    const url = new URL(req.url ?? "/", "http://x");
    const outboxFile = /^\/outbox\/(\d+)\/file(\/done)?$/.exec(url.pathname);
    if (outboxFile) {
      const n = Number(outboxFile[1]);
      if (req.method === "POST" && outboxFile[2]) {
        bot.filesDone.push(n);
        delete bot.files[n];
        return send(res, 200, { ok: true });
      }
      const f = bot.files[n] as { mime: string; data: Buffer; fail?: number } | undefined;
      if (!f) return send(res, 404, { error: "gone" });
      if (f.fail) return send(res, f.fail, { error: "hiccup" });
      res.writeHead(200, { "content-type": f.mime });
      res.end(f.data);
      return;
    }
    if (req.method === "GET" && url.pathname === "/outbox") {
      const after = Number(url.searchParams.get("after") ?? 0);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ items: bot.outbox.filter((i) => i.id > after) }));
      return;
    }
    const sees = (name: string, who: string | null) => !bot.privateLists[name] || bot.privateLists[name].includes(who ?? "");
    if (req.method === "GET" && url.pathname === "/lists") {
      const who = url.searchParams.get("user_id");
      return send(res, 200, {
        lists: Object.entries(bot.lists).filter(([name]) => sees(name, who)).map(([name, items]) => ({
          name,
          count: items.filter((i) => !i.done && !i.archived).length,
          done: items.filter((i) => i.done && !i.archived).length,
          archived: bot.archivedLists.includes(name),
          shared: bot.privateLists[name] ? "me" : "family",
        })),
      });
    }
    if (req.method === "GET" && url.pathname.startsWith("/lists/")) {
      const name = decodeURIComponent(url.pathname.slice(7)).toLowerCase();
      if (!sees(name, url.searchParams.get("user_id"))) return send(res, 404, { error: "no such list" });
      return send(res, 200, { name, items: bot.lists[name] ?? [] });
    }
    if (req.method === "GET" && url.pathname === "/notes") return send(res, 200, { facts: bot.facts });
    if (req.method === "GET" && url.pathname === "/people") return send(res, 200, { people: bot.people });
    if (req.method === "GET" && url.pathname === "/calendar/all") return send(res, 200, { events: bot.events });
    const oneEvent = /^\/calendar\/([0-9a-z]+)$/.exec(url.pathname);
    if (req.method === "GET" && oneEvent) {
      const found = bot.events.find((e) => e.id === oneEvent[1]);
      return found ? send(res, 200, { event: found }) : send(res, 404, { error: "no such event" });
    }
    if (req.method === "GET" && url.pathname.startsWith("/timetable/")) {
      const who = decodeURIComponent(url.pathname.slice(11)).toLowerCase();
      const saved = bot.timetables[who];
      return send(res, 200, saved ?? { week: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] }, updated: null, source: "" });
    }
    if (req.method === "GET" && url.pathname === "/approvals/always") {
      return send(res, 200, { keys: bot.always[url.searchParams.get("user_id") ?? ""] ?? [] });
    }
    if (req.method === "GET" && url.pathname === "/meals") {
      const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
      return send(res, 200, { days: Object.fromEntries(Object.entries(bot.meals).filter(([d]) => d >= from && d <= to)), updated: null });
    }
    if (req.method === "GET" && url.pathname === "/food") {
      const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
      const pick = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([d]) => d >= from && d <= to));
      return send(res, 200, { days: pick(bot.food.days), votes: pick(bot.food.votes), updated: null, source: bot.food.source });
    }
    if (req.method === "GET" && url.pathname === "/calendar") {
      const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return send(res, 400, { error: "from must be a date written YYYY-MM-DD" });
      return send(res, 200, { events: bot.events.filter((e) => e.date >= from && e.date <= to) });
    }
    if (["/backup", "/backup/status", "/erase", "/import"].includes(url.pathname)) {
      const fails = bot.options.backupFails;
      if (fails && url.pathname !== "/backup/status") return send(res, fails.status, { error: fails.error });
      if (url.pathname === "/backup/status") return send(res, 200, { empty: Object.keys(bot.lists).length === 0 });
      if (req.method === "GET" && url.pathname === "/backup") {
        // Like the real Buddy, its outbox and lists are part of what's backed up.
        atBackup = { outbox: bot.outbox.map((i) => ({ ...i })), lists: JSON.parse(JSON.stringify(bot.lists)) };
        res.writeHead(200, { "content-type": "application/gzip" });
        return res.end(bot.backupPart);
      }
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        bot.imported.push(Buffer.concat(chunks));
        const from = url.pathname === "/import" ? atBackup : { outbox: [], lists: {} };
        if (url.pathname === "/erase") bot.imported.pop();
        bot.outbox.splice(0, bot.outbox.length, ...from.outbox);
        for (const name of Object.keys(bot.lists)) delete bot.lists[name];
        Object.assign(bot.lists, JSON.parse(JSON.stringify(from.lists)));
        send(res, 200, url.pathname === "/import" ? { imported: 1 } : { ok: true });
      });
      return;
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      // The pretend Sarvam: speech to text (the tests point sarvamUrl here).
      if (req.method === "POST" && url.pathname === "/speech-to-text") {
        const key = String(req.headers["api-subscription-key"] ?? "");
        bot.heard.push({ key, form: body });
        if (key !== "sarvam-test-key") return send(res, 403, { error: { message: "Invalid API key" } });
        // Like the real Sarvam: a file type with extra details ("audio/webm;codecs=opus") is refused.
        if (/Content-Type: [^\r\n]*;/.test(body)) return send(res, 400, { error: { message: "Invalid file type" } });
        return send(res, 200, { request_id: "r1", transcript: "add milk to groceries", language_code: "en-IN" });
      }
      const rename = /^\/lists\/([^/]+)\/rename$/.exec(url.pathname);
      if (req.method === "POST" && rename) {
        const old = decodeURIComponent(rename[1]);
        const { to, user_id } = JSON.parse(body || "{}");
        if (!sees(old, user_id ?? null)) return send(res, 404, { error: "no such list" });
        if (bot.lists[to.toLowerCase()]) return send(res, 409, { error: "there's already a list called " + to.toLowerCase() });
        bot.lists[to.toLowerCase()] = bot.lists[old] ?? [];
        delete bot.lists[old];
        return send(res, 200, { ok: true, list: to.toLowerCase(), label: to.toLowerCase() });
      }
      const share = /^\/lists\/([^/]+)\/share$/.exec(url.pathname);
      if (req.method === "POST" && share) {
        const b = JSON.parse(body || "{}");
        bot.shares.push({ list: decodeURIComponent(share[1]), ...b });
        return send(res, 200, { ok: true, shared: b.people ? "people" : "family", people: b.people ?? [] });
      }
      if (req.method === "PUT" && url.pathname === "/clock") {
        bot.clocks.push(JSON.parse(body).tz);
        return send(res, 200, { ok: true });
      }
      if (req.method === "PUT" && url.pathname === "/accounts") {
        bot.accounts.push(JSON.parse(body));
        return send(res, 200, { saved: 1 });
      }
      const change = /^\/lists\/([^/]+)\/(add|remove|tick|untick|archive-done|clear|archive|unarchive)$/.exec(url.pathname);
      if (req.method === "POST" && change) {
        const name = decodeURIComponent(change[1]).toLowerCase();
        const { items = [], by, user_id } = JSON.parse(body || "{}");
        if (!sees(name, user_id ?? null)) {
          return change[2] === "add"
            ? send(res, 409, { error: "someone else already has a private list called " + name + ". Pick another name" })
            : send(res, 404, { error: "no such list" });
        }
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
        return send(res, 200, { ok: true, said: "ok", list: name });
      }
      const edit = /^\/lists\/([^/]+)\/edit$/.exec(url.pathname);
      if (req.method === "POST" && edit) {
        const name = decodeURIComponent(edit[1]).toLowerCase();
        const { item, text, user_id } = JSON.parse(body || "{}");
        if (!sees(name, user_id ?? null)) return send(res, 404, { error: "no such list" });
        const list = bot.lists[name] ?? [];
        const newName = String(text).split(",")[0].trim().toLowerCase();
        if (list.some((x) => x.name === newName && x.name !== item)) return send(res, 409, { error: newName + " is already on the list" });
        for (const x of list) if (x.name === item) x.name = newName;
        return send(res, 200, { ok: true });
        return send(res, 200, { ok: true });
      }
      if (req.method === "PUT" && url.pathname === "/papers") {
        bot.papers.push(JSON.parse(body));
        return send(res, 200, { ok: true });
      }
      if (req.method === "PUT" && url.pathname === "/logins") {
        bot.logins.push(JSON.parse(body));
        return send(res, 200, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/approvals/always/stop") {
        const b = JSON.parse(body);
        bot.always[b.user_id] = (bot.always[b.user_id] ?? []).filter((k) => k !== b.key);
        return send(res, 200, { ok: true });
      }
      if (req.method === "PUT" && url.pathname === "/ai") {
        bot.ai.push(JSON.parse(body));
        return send(res, 200, { ok: true });
      }
      const b = body ? JSON.parse(body) : {};
      if (req.method === "POST" && url.pathname === "/people") {
        if (bot.people.some((p) => p.name.toLowerCase() === String(b.name).toLowerCase())) return send(res, 409, { error: b.name + " is already in the family" });
        const person = { id: "p" + (bot.people.length + 1), name: b.name, kind: b.kind ?? "kid", class_name: b.class_name ?? "", colour: "#2F6DB5" };
        bot.people.push(person);
        return send(res, 200, { person });
      }
      if (req.method === "POST" && url.pathname === "/notes") {
        if (!String(b.text ?? "").trim()) return send(res, 400, { error: "type the fact" });
        const fact = { id: "f0000" + bot.facts.length, person: b.person, kind: b.kind, text: b.text, by: "grown-up", at: "2026-11-24T10:00:00" };
        bot.facts.push(fact);
        return send(res, 200, { fact });
      }
      const nm = /^\/notes\/([^/]+)\/(edit|remove)$/.exec(url.pathname);
      if (req.method === "POST" && nm) {
        const fact = bot.facts.find((f) => f.id === nm[1]);
        if (!fact) return send(res, 404, { error: "That fact is gone." });
        if (nm[2] === "remove") {
          bot.facts.splice(bot.facts.indexOf(fact), 1);
          return send(res, 200, { ok: true });
        }
        Object.assign(fact, b, { by: "grown-up" });
        return send(res, 200, { fact });
      }
      const pm = /^\/people\/([^/]+)\/(edit|remove)$/.exec(url.pathname);
      if (req.method === "POST" && pm) {
        if (pm[2] === "remove") bot.people = bot.people.filter((p) => p.id !== pm[1]);
        else Object.assign(bot.people.find((p) => p.id === pm[1]) ?? {}, b);
        return send(res, 200, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/calendar/add") {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(b.event?.date ?? "")) return send(res, 400, { error: "date must be a date written YYYY-MM-DD" });
        const same = bot.events.find((e: any) => b.source === "upload" && e.title === b.event.title && e.date === b.event.date);
        if (same) return send(res, 200, { event: same, duplicate: true });
        const event = { ...b.event, id: "e" + (bot.events.length + 1), added_by: b.by, added_by_chat: b.by_chat, source: b.source ?? "app" };
        bot.events.push(event);
        return send(res, 200, { event });
      }
      const em = /^\/calendar\/([^/]+)\/(edit|remove)$/.exec(url.pathname);
      if (req.method === "POST" && em && em[1] !== "read") {
        if (em[2] === "remove") bot.events = bot.events.filter((e) => e.id !== em[1]);
        else Object.assign(bot.events.find((e) => e.id === em[1]) ?? {}, b.changes);
        return send(res, 200, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/timetable/read") {
        bot.uploads.push(b);
        return send(res, 200, { week: { mon: [{ start: "08:10", end: "", name: "Maths", detail: "", kind: "subject" }] } });
      }
      if (req.method === "POST" && url.pathname.startsWith("/timetable/")) {
        const who = decodeURIComponent(url.pathname.slice(11)).toLowerCase();
        if (b.week?.mon?.some((p: any) => !/^\d\d:\d\d$/.test(p.start))) return send(res, 400, { error: "a period's start must be HH:MM, like 08:10" });
        bot.timetables[who] = { week: b.week, updated: "2026-11-23T20:12", source: b.source ?? "" };
        return send(res, 200, { week: b.week });
      }
      if (req.method === "POST" && url.pathname === "/approvals/answer") {
        bot.taps.push(b);
        const asked = bot.outbox.find((i) => i.ask === b.number);
        if (!asked) return send(res, 200, { outcome: "gone", reply: null, outbox_id: null });
        if (b.choice === "code" && !/^[A-Za-z0-9-]{3,12}$/.test(String(b.code ?? ""))) {
          return send(res, 200, { outcome: "bad code", reply: null, outbox_id: null });
        }
        const reply = b.choice === "no" ? "Cancelled. Nothing was done." : "Done: " + b.choice;
        const outbox_id = nextId();
        bot.outbox.push({ id: outbox_id, chat_id: asked.chat_id, text: reply, at: "x" });
        return send(res, 200, { outcome: b.choice, reply, outbox_id });
      }
      if (req.method === "POST" && url.pathname === "/meals") {
        Object.assign(bot.meals, b.days);
        return send(res, 200, { saved: Object.keys(b.days ?? {}).length });
      }
      if (req.method === "POST" && url.pathname === "/food/read") {
        bot.uploads.push(b);
        return send(res, 200, { days: { "2026-11-23": { breakfast: "Poha", snack: "", lunch: "Rajma rice", note: "" } } });
      }
      if (req.method === "POST" && url.pathname === "/food") {
        Object.assign(bot.food.days, b.days);
        bot.food.source = b.source ?? "";
        return send(res, 200, { saved: Object.keys(b.days ?? {}).length });
      }
      if (req.method === "POST" && url.pathname === "/food/vote") {
        if (!["yum", "no"].includes(b.vote)) return send(res, 400, { error: "vote must be yum or no" });
        (bot.food.votes[b.date] ??= {})[b.kid] = b.vote;
        return send(res, 200, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/calendar/read") {
        bot.uploads.push(b);
        if (b.kind === "application/msword") return send(res, 422, { error: "I can read a PDF or a photo (JPEG, PNG or WebP) of the school calendar." });
        return send(res, 200, { events: bot.readResult });
      }
      const msg = b;
      bot.received.push(msg);
      // Like the real door, the reply also waits in the outbox.
      const reply = "ok: " + msg.text;
      setTimeout(() => {
        // Something Buddy sends while it works, such as a Yes / No question, goes in first.
        bot.options.duringTurn?.(msg);
        const outbox_id = nextId();
        // A reply names its thread, as the real door does.
        bot.outbox.push({ id: outbox_id, chat_id: msg.thread ? `${msg.chat_id}#${msg.thread}` : msg.chat_id, text: reply, at: "x" });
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
    adminSetupCode: undefined,
    authSecret: "test-auth-secret-that-is-long-enough-123",
    botUrl,
    workerSecret: "worker-secret",
    appOrigin: "http://localhost:8081",
    publicUrl: "http://localhost:3000",
    port: 3000,
    botTimeoutMs: 2000,
    appDist: undefined,
    dataKey: "a".repeat(64),
    sarvamUrl: botUrl,
    familyName: undefined,
    checkAiKeys: false,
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
    // Like a browser: new cookies replace ones with the same name, and emptied or expired ones go.
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) {
      const jar = new Map(cookie ? cookie.split("; ").map((c) => [c.split("=")[0], c] as [string, string]) : []);
      for (const line of set) {
        const pair = line.split(";")[0];
        const [name, value] = [pair.split("=")[0], pair.slice(pair.indexOf("=") + 1)];
        if (!value || /max-age=0|expires=thu, 01 jan 1970/i.test(line)) jar.delete(name);
        else jar.set(name, pair);
      }
      cookie = [...jar.values()].join("; ");
    }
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
