// Family papers: grown-ups keep important files (passports, insurance) on the family server.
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

const PDF = new Uint8Array(new TextEncoder().encode("%PDF-1.7 pretend passport"));

function add(who: { cookie: string }, fields: Record<string, string>, bytes: Uint8Array<ArrayBuffer> = PDF, name = "passport.pdf") {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "application/pdf" }), name);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return server.app.request("/api/papers", {
    method: "POST",
    body: form,
    headers: { cookie: who.cookie, origin: "http://localhost:8081", "x-forwarded-for": "10.8.8.8" },
  });
}

test("a grown-up saves a paper; the family sees it in the list and can open the file", async () => {
  const admin = await signInAdmin(server);
  const asha = await joinAs(server, admin, "asha", "Asha");
  const res = await add(admin, { title: "Aarav's passport", person: "Aarav", expires: "2027-03-14" });
  expect(res.status).toBe(201);
  const list = (await asha.call("GET", "/api/papers")).body;
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ title: "Aarav's passport", person: "Aarav", expires: "2027-03-14", filename: "passport.pdf", kind: "pdf" });
  expect(list[0].data).toBeUndefined();
  const file = await server.app.request(`/api/papers/${list[0].id}/file`, { headers: { cookie: asha.cookie } });
  expect(file.status).toBe(200);
  expect(file.headers.get("content-type")).toBe("application/pdf");
  expect(file.headers.get("x-content-type-options")).toBe("nosniff");
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF);
});

test("a paper needs a name, and only PDFs and photos are kept", async () => {
  const admin = await signInAdmin(server);
  expect((await add(admin, { title: "  " })).status).toBe(422);
  const html = new Uint8Array(new TextEncoder().encode("<html><script>alert(1)</script>"));
  expect((await add(admin, { title: "Bad" }, html, "x.pdf")).status).toBe(422);
  expect((await admin.call("GET", "/api/papers")).body).toEqual([]);
});

test("a paper can be changed and removed", async () => {
  const admin = await signInAdmin(server);
  await add(admin, { title: "Car insurance" });
  const [paper] = (await admin.call("GET", "/api/papers")).body;
  expect(paper.person).toBe("");
  const edit = await admin.call("POST", `/api/papers/${paper.id}/edit`, { title: "Car insurance (Swift)", expires: "2027-01-31", person: "" });
  expect(edit.status).toBe(200);
  expect((await admin.call("GET", "/api/papers")).body[0]).toMatchObject({ title: "Car insurance (Swift)", expires: "2027-01-31" });
  expect((await admin.call("POST", `/api/papers/${paper.id}/edit`, { expires: "next year" })).status).toBe(422);
  expect((await admin.call("POST", `/api/papers/${paper.id}/remove`)).status).toBe(200);
  expect((await admin.call("GET", "/api/papers")).body).toEqual([]);
  expect((await admin.call("POST", `/api/papers/${paper.id}/remove`)).status).toBe(404);
});

test("signed-out people can't list or open papers", async () => {
  const admin = await signInAdmin(server);
  await add(admin, { title: "Passport" });
  const [paper] = (await admin.call("GET", "/api/papers")).body;
  const stranger = client(server);
  expect((await stranger.call("GET", "/api/papers")).status).toBe(401);
  expect((await server.app.request(`/api/papers/${paper.id}/file`)).status).toBe(401);
});
