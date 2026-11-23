// About the family: every grown-up can read and change what Buddy remembers; kids and strangers can't.
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "../src/app.js";
import { client, freshServer, joinAs, signInAdmin, startFakeBot, type FakeBot } from "./helpers.js";

let bot: FakeBot;
let server: Server;
beforeEach(async () => {
  bot = await startFakeBot();
  server = await freshServer(bot);
  bot.people.push({ id: "p1", name: "Aarav", kind: "kid", class_name: "3B", colour: "#2F6DB5" });
});
afterEach(async () => {
  await server.close();
  await bot.close().catch(() => {});
});

test("a grown-up adds, changes and deletes a fact, and another grown-up can too", async () => {
  const admin = await signInAdmin(server);
  const added = await admin.call("POST", "/api/notes", { person: "Aarav", kind: "health", text: "Allergic to peanuts." });
  expect(added.status).toBe(200);
  const id = added.body.fact.id;
  expect(bot.facts).toEqual([expect.objectContaining({ person: "Aarav", kind: "health", text: "Allergic to peanuts." })]);

  const asha = await joinAs(server, admin, "asha", "Asha");
  expect((await asha.call("GET", "/api/notes")).body.facts).toHaveLength(1);
  const edited = await asha.call("POST", `/api/notes/${id}/edit`, { text: "Allergic to cashews.", extra: "dropped" });
  expect(edited.status).toBe(200);
  expect(bot.facts[0].text).toBe("Allergic to cashews.");
  expect(bot.facts[0].extra).toBeUndefined();

  expect((await admin.call("POST", `/api/notes/${id}/remove`)).status).toBe(200);
  expect(bot.facts).toEqual([]);
});

test("a fact deleted on another phone is a 404, and a bad fact is a 400 with Buddy's reason", async () => {
  const admin = await signInAdmin(server);
  expect((await admin.call("POST", "/api/notes/f99999/edit", { text: "x" })).status).toBe(404);
  const bad = await admin.call("POST", "/api/notes", { person: "Aarav", kind: "food", text: " " });
  expect(bad.status).toBe(400);
  expect(bad.body.error).toBe("Type the fact");
});

test("signed-out people and kids on the family iPad can't read or change facts", async () => {
  bot.facts.push({ id: "f00001", person: "Aarav", kind: "health", text: "Allergic to peanuts.", by: "buddy", at: "" });
  const stranger = client(server);
  const ipad = await signInAdmin(server);
  await ipad.call("POST", "/api/device");
  await ipad.call("POST", "/api/device/kid", { id: "p1" });
  for (const who of [stranger, ipad]) {
    expect((await who.call("GET", "/api/notes")).status).toBe(401);
    expect((await who.call("POST", "/api/notes", { person: "Aarav", kind: "food", text: "x" })).status).toBe(401);
    expect((await who.call("POST", "/api/notes/f00001/edit", { text: "x" })).status).toBe(401);
    expect((await who.call("POST", "/api/notes/f00001/remove")).status).toBe(401);
  }
  expect(bot.facts).toHaveLength(1);
});
