// Private and shared lists: the server always tells Buddy who is asking, and passes on Buddy's
// answer. Someone else's private list is "not found", and its name can't be reused.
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

async function family() {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const ashaId = (await asha.call("GET", "/api/me")).body.id;
  const adminId = (await admin.call("GET", "/api/me")).body.id;
  return { admin, asha, ashaId, adminId };
}

test("each person sees only the lists Buddy says they may", async () => {
  const { admin, asha, ashaId } = await family();
  // (The pretend Buddy keeps its own objects, so they're filled in rather than replaced.)
  Object.assign(bot.lists, { groceries: [{ name: "milk", by: "Asha", added: "x" }], secret: [{ name: "ring", by: "Asha", added: "x" }] });
  Object.assign(bot.privateLists, { secret: [ashaId] });
  expect((await asha.call("GET", "/api/lists")).body.map((l: any) => l.name)).toEqual(["groceries", "secret"]);
  expect((await admin.call("GET", "/api/lists")).body.map((l: any) => l.name)).toEqual(["groceries"]);
  expect((await asha.call("GET", "/api/lists/secret")).status).toBe(200);
  expect((await admin.call("GET", "/api/lists/secret")).status).toBe(404);
  expect((await admin.call("POST", "/api/lists/secret/done", { item: "ring" })).status).toBe(404);
  expect((await admin.call("POST", "/api/lists/secret/edit", { item: "ring", text: "watch" })).status).toBe(404);
  const taken = await admin.call("POST", "/api/lists/secret/items", { text: "cake" });
  expect(taken.status).toBe(409);
  expect(taken.body.error).toMatch(/^Someone else already has a private list/);
});

test("a new list can start private, and who sees it can be changed", async () => {
  const { asha, ashaId, adminId } = await family();
  expect((await asha.call("POST", "/api/lists/gift%20ideas/items", { text: "watch", private: true })).status).toBe(201);
  const r = await asha.call("POST", "/api/lists/gift%20ideas/share", { people: [adminId, "nobody-like-this"] });
  expect(r.status).toBe(200);
  // Always with the person asking first; unknown ids are dropped before Buddy sees them.
  expect(bot.shares.at(-1)).toEqual({ list: "gift ideas", user_id: ashaId, people: [ashaId, adminId] });
  await asha.call("POST", "/api/lists/gift%20ideas/share", { people: null });
  expect(bot.shares.at(-1)).toEqual({ list: "gift ideas", user_id: ashaId, people: null });
});

test("Buddy is handed the family's names, again only when they change", async () => {
  await family();
  await server.pollOutbox();
  await server.pollOutbox();
  expect(bot.accounts).toHaveLength(1);
  expect(bot.accounts[0].accounts.map((a: any) => a.name).sort()).toEqual(["Asha", "admin"]);
});
