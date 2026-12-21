import { afterEach, beforeEach, expect, test } from "vitest";
import { createSignUp, type SignUp } from "../src/app.js";
import { suggestAddress, tidyAddress } from "../src/address.js";
import type { Config } from "../src/config.js";
import type { Host, NewFamily } from "../src/hosts/types.js";
import type { Email } from "../src/mail.js";

const config: Config = {
  databaseUrl: process.env.TEST_DATABASE_URL ?? "postgres://localhost/familybuddy_signup_test",
  publicUrl: "https://fambuddy.app",
  port: 3100,
  operatorPassword: "operator-password-1",
  operatorEmail: "us@example.com",
  resendApiKey: undefined,
  mailFrom: "Family Buddy <hello@fambuddy.app>",
  railway: undefined,
  familyDomain: undefined,
  vercel: undefined,
};

type FakeHost = Host & { made: NewFamily[]; removed: string[]; changed: { ref: string; key: string; value: string }[]; failNext?: string };
function fakeHost(): FakeHost {
  const host: FakeHost = {
    name: "Pretend host",
    made: [],
    removed: [],
    changed: [],
    async create(family, onRef, ready) {
      const ref = "proj-" + family.slug;
      await onRef(ref);
      if (host.failNext) {
        const why = host.failNext;
        host.failNext = undefined;
        throw new Error(why);
      }
      host.made.push(family);
      const url = `https://${family.slug}.example.app`;
      if (!(await ready(url))) throw new Error("not answering");
      return { ref, url };
    },
    async changeServerSetting(ref, url, key, value, ready) {
      if (host.failNext) {
        const why = host.failNext;
        host.failNext = undefined;
        throw new Error(why);
      }
      host.changed.push({ ref, key, value });
      if (!(await ready(url))) throw new Error("not answering");
    },
    async remove(ref) {
      host.removed.push(ref);
    },
  };
  return host;
}

let host: FakeHost;
let mail: Email[];
let signUp: SignUp;
beforeEach(async () => {
  host = fakeHost();
  mail = [];
  signUp = await createSignUp(config, { host, mailer: { send: async (e) => void mail.push(e) }, ready: async () => true });
  await signUp.pool.query(`TRUNCATE families RESTART IDENTITY`);
  AUTH = (await signInOperator()).headers.get("set-cookie")!.split(";")[0];
});
afterEach(async () => {
  await signUp.close();
});

let address = 1;
const form = (fields: Record<string, string>) =>
  signUp.app.request("/signup", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": `10.0.0.${address++}` },
    body: new URLSearchParams(fields).toString(),
  });
// Signed in as the operator: the cookie the sign-in page hands out.
let AUTH = "";
async function signInOperator(password = "operator-password-1") {
  return signUp.app.request("/admin/sign-in", {
    method: "POST",
    headers: { origin: "https://fambuddy.app", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ password }).toString(),
  });
}
const operator = (method: string, path: string) =>
  signUp.app.request(path, { method, headers: { cookie: AUTH, origin: "https://fambuddy.app" } });
const families = async () => (await signUp.pool.query(`SELECT * FROM families ORDER BY id`)).rows;
const settle = () => Promise.all([...signUp.building]);

test("the website is at / and its buttons go to the sign-up form", async () => {
  const site = await (await signUp.app.request("/")).text();
  expect(site).toContain("One Buddy.");
  expect(site).toContain('href="/signup"');
  expect(site).not.toContain('href="#join"');
  const res = await signUp.app.request("/signup");
  expect(res.status).toBe(200);
  expect(await res.text()).toContain("Get your own Family Buddy");
});

test("signing up puts the family on the list and tells us", async () => {
  const res = await form({ email: "Asha@Example.com", family: "The Raos", note: "Two kids", address: "raos" });
  expect(res.status).toBe(200);
  expect(await res.text()).toContain("you're on the list");
  const [f] = await families();
  expect(f).toMatchObject({ email: "asha@example.com", family_name: "The Raos", note: "Two kids", status: "waiting" });
  expect(f.slug).toBe("raos");
  expect(mail).toHaveLength(1);
  expect(mail[0]).toMatchObject({ to: "us@example.com", subject: "New Family Buddy sign-up: The Raos" });
  expect(host.made).toHaveLength(0);
});

test("signing up twice with the same email adds only one", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  await form({ email: "asha@example.com", family: "Raos again", address: "raos-again" });
  expect(await families()).toHaveLength(1);
});

test("a missing email or family name is asked for again", async () => {
  expect((await form({ email: "nope", family: "Raos", address: "raos" })).status).toBe(400);
  expect((await form({ email: "a@b.co", family: " ", address: "blank-one" })).status).toBe(400);
  expect(await families()).toHaveLength(0);
});

test("robots that fill in the hidden box are thanked and ignored", async () => {
  const res = await form({ email: "bot@spam.com", family: "Spam", website: "http://spam" });
  expect(res.status).toBe(200);
  expect(await families()).toHaveLength(0);
});

test("the operator page needs the operator password", async () => {
  const out = await signUp.app.request("/admin/");
  expect(out.status).toBe(303);
  expect(out.headers.get("location")).toBe("/admin/sign-in");
  expect((await signInOperator("wrong-password")).status).toBe(401);
  expect((await signUp.app.request("/admin/families/1/approve", { method: "POST", headers: { origin: "https://fambuddy.app" } })).status).toBe(401);
  const forged = "fb_operator=" + (Date.now() + 60_000) + ".abc";
  expect((await signUp.app.request("/admin/", { headers: { cookie: forged } })).status).toBe(303);
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  const page = await operator("GET", "/admin/");
  expect(page.status).toBe(200);
  expect(await page.text()).toContain("The Raos");
});

test("signing out ends the operator's session", async () => {
  const out = await operator("POST", "/admin/sign-out");
  expect(out.status).toBe(303);
  expect(out.headers.get("location")).toBe("/admin/sign-in");
  expect(out.headers.get("set-cookie")).toMatch(/fb_operator=;.*Max-Age=0/);
  const page = await (await operator("GET", "/admin/")).text();
  expect(page).toContain('action="/admin/sign-out"');
});

test("too many wrong operator passwords are stopped for a while", async () => {
  for (let i = 0; i < 10; i++) await signInOperator("wrong-password");
  expect((await signInOperator()).status).toBe(429);
});

test("the operator page shows each family's counts, and totals at the top", async () => {
  await signUp.close();
  const asked: string[] = [];
  signUp = await createSignUp(config, {
    host,
    mailer: { send: async (e) => void mail.push(e) },
    ready: async () => true,
    stats: async (url, code) => {
      asked.push(code);
      return { people: 4, lastActive: new Date(Date.now() - 3 * 3600_000).toISOString(), messagesThisWeek: 12, activeThisWeek: 3 };
    },
  });
  await signUp.pool.query(`TRUNCATE families RESTART IDENTITY`);
  AUTH = (await signInOperator()).headers.get("set-cookie")!.split(";")[0];
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  await form({ email: "b@example.com", family: "The Bs", address: "family-b" });
  await operator("POST", "/admin/families/1/approve");
  await settle();
  const page = await (await operator("GET", "/admin/")).text();
  expect(asked).toEqual([host.made[0].serverSettings.ADMIN_SETUP_CODE]);
  expect(page).toContain("3 hours ago");
  expect(page).toContain("3 chatted this week");
  expect(page).toMatch(/<b>1<\/b><span>Waiting for you/);
  expect(page).toMatch(/<b>4<\/b><span>People in them/);
  expect(page).toMatch(/<b>12<\/b><span>Messages to Buddy this week/);
  // Asked again only after 5 minutes.
  await operator("GET", "/admin/");
  expect(asked).toHaveLength(1);
});

test("changes are only accepted from the operator page itself", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  const res = await signUp.app.request("/admin/families/1/approve", {
    method: "POST",
    headers: { cookie: AUTH, origin: "https://evil.example" },
  });
  expect(res.status).toBe(403);
  expect((await families())[0].status).toBe("waiting");
});

test("approving makes the family's Family Buddy and emails the one-time sign-in link", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  mail.length = 0;
  expect((await operator("POST", "/admin/families/1/approve")).status).toBe(303);
  await settle();
  const [f] = await families();
  expect(f.status).toBe("ready");
  expect(f.url).toBe(`https://${f.slug}.example.app`);
  expect(f.ref).toBe("proj-" + f.slug);
  const code = host.made[0].serverSettings.ADMIN_SETUP_CODE;
  expect(code).toMatch(/^[0-9a-f]{64}$/);
  // The family's name goes along, so their app says "Raos Buddy" from the start.
  expect(host.made[0].serverSettings.FAMILY_NAME).toBe("The Raos");
  expect(f.setup_link).toBe(`${f.url}/setup/${code}`);
  expect(mail).toHaveLength(1);
  expect(mail[0].to).toBe("asha@example.com");
  expect(mail[0].subject).toBe("Your Family Buddy is ready");
  expect(mail[0].text).toContain(f.setup_link);
});

test("a family's admin who forgot their password gets a new one-time link", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  await operator("POST", "/admin/families/1/approve");
  await settle();
  const [before] = await families();
  mail.length = 0;
  expect((await operator("POST", "/admin/families/1/new-link")).status).toBe(303);
  await settle();
  const [f] = await families();
  expect(host.changed).toHaveLength(1);
  expect(host.changed[0]).toMatchObject({ ref: f.ref, key: "ADMIN_SETUP_CODE" });
  const code = host.changed[0].value;
  expect(code).toMatch(/^[0-9a-f]{64}$/);
  expect(code).not.toBe(host.made[0].serverSettings.ADMIN_SETUP_CODE);
  expect(f.setup_link).toBe(`${f.url}/setup/${code}`);
  expect(f.setup_link).not.toBe(before.setup_link);
  expect(f.status).toBe("ready");
  expect(f.error).toBeNull();
  expect(mail).toHaveLength(1);
  expect(mail[0].to).toBe("asha@example.com");
  expect(mail[0].subject).toBe("A new sign-in link for your Family Buddy");
  expect(mail[0].text).toContain(f.setup_link);
});

test("a new link can't be made before the family is ready, and a failure is shown", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  expect((await operator("POST", "/admin/families/1/new-link")).status).toBe(409);
  await operator("POST", "/admin/families/1/approve");
  await settle();
  const [before] = await families();
  host.failNext = "Railway said: no";
  mail.length = 0;
  await operator("POST", "/admin/families/1/new-link");
  await settle();
  const [f] = await families();
  expect(f.error).toContain("Railway said: no");
  expect(f.setup_link).toBe(before.setup_link);
  expect(mail).toHaveLength(0);
});

test("each family gets its own sign-in code", async () => {
  await form({ email: "a@example.com", family: "A", address: "family-a" });
  await form({ email: "b@example.com", family: "B", address: "family-b" });
  await operator("POST", "/admin/families/1/approve");
  await operator("POST", "/admin/families/2/approve");
  await settle();
  const [a, b] = host.made.map((m) => m.serverSettings.ADMIN_SETUP_CODE);
  expect(a).not.toBe(b);
});

test("a failed build can be tried again, and the half-made one is removed first", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  host.failNext = "Railway said: out of projects";
  await operator("POST", "/admin/families/1/approve");
  await settle();
  let [f] = await families();
  expect(f).toMatchObject({ status: "failed", error: "Railway said: out of projects", ref: "proj-" + f.slug });
  await operator("POST", "/admin/families/1/approve");
  await settle();
  [f] = await families();
  expect(host.removed).toEqual(["proj-" + f.slug]);
  expect(f).toMatchObject({ status: "ready", error: null });
});

test("a family that never answers is marked as not working", async () => {
  await signUp.close();
  signUp = await createSignUp(config, { host, mailer: { send: async (e) => void mail.push(e) }, ready: async () => false });
  await signUp.pool.query(`TRUNCATE families RESTART IDENTITY`);
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  await operator("POST", "/admin/families/1/approve");
  await settle();
  expect((await families())[0]).toMatchObject({ status: "failed", error: "not answering" });
});

test("approving twice doesn't make two", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  await operator("POST", "/admin/families/1/approve");
  expect((await operator("POST", "/admin/families/1/approve")).status).toBe(409);
  await settle();
  expect(host.made).toHaveLength(1);
});

test("declining emails the family and makes nothing", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  mail.length = 0;
  await operator("POST", "/admin/families/1/decline");
  expect((await families())[0].status).toBe("declined");
  expect(mail[0]).toMatchObject({ to: "asha@example.com", subject: "About your Family Buddy sign-up" });
  expect(host.made).toHaveLength(0);
});

test("the ready email can be sent again", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  await operator("POST", "/admin/families/1/approve");
  await settle();
  mail.length = 0;
  await operator("POST", "/admin/families/1/resend");
  expect(mail).toHaveLength(1);
  expect(mail[0].text).toContain((await families())[0].setup_link);
});

test("removing a family removes its Family Buddy and forgets the link", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  await operator("POST", "/admin/families/1/approve");
  await settle();
  await operator("POST", "/admin/families/1/remove");
  const [f] = await families();
  expect(host.removed).toEqual(["proj-" + f.slug]);
  expect(f).toMatchObject({ status: "removed", ref: null, setup_link: null });
});

test("a build cut short by a restart shows as failed", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  await signUp.pool.query(`UPDATE families SET status = 'building'`);
  await signUp.close();
  signUp = await createSignUp(config, { host, mailer: { send: async () => {} }, ready: async () => true });
  expect((await families())[0].status).toBe("failed");
});

test("the form asks for an address, and the checker says whether it's free", async () => {
  expect(await (await signUp.app.request("/signup")).text()).toContain('name="address"');
  const ask = async (name: string) => (await signUp.app.request("/check-address?name=" + encodeURIComponent(name))).json();
  expect(await ask("Raos")).toEqual({ ok: true, name: "raos" });
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  expect(await ask("raos")).toMatchObject({ ok: false, why: "Another family already has that one. Try another." });
  expect(await ask("www")).toMatchObject({ ok: false, why: "That one is kept for Family Buddy itself. Try another." });
  expect(await ask("ab")).toMatchObject({ ok: false, why: "Use at least 3 letters or numbers." });
  expect(await ask("rao's")).toMatchObject({ ok: false, why: "Use only letters, numbers and dashes." });
  expect(await ask("-raos")).toMatchObject({ ok: false });
  expect(await ask("the rao family")).toEqual({ ok: true, name: "the-rao-family" });
});

test("a taken address is refused on the form, and the family can pick another", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  const res = await form({ email: "ravi@example.com", family: "Other Raos", address: "Raos" });
  expect(res.status).toBe(409);
  const page = await res.text();
  expect(page).toContain("Another family already has that one");
  expect(page).toContain('value="ravi@example.com"');
  expect((await form({ email: "ravi@example.com", family: "Other Raos", address: "raos-2" })).status).toBe(200);
  expect((await families()).map((f) => f.slug)).toEqual(["raos", "raos-2"]);
});

test("two families picking the same address at the same moment: only one gets it", async () => {
  const both = await Promise.all([
    form({ email: "one@example.com", family: "One", address: "sharma" }),
    form({ email: "two@example.com", family: "Two", address: "sharma" }),
  ]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await families()).toHaveLength(1);
});

test("a declined family's address is free again", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "raos" });
  await operator("POST", "/admin/families/1/decline");
  expect((await form({ email: "ravi@example.com", family: "Raos", address: "raos" })).status).toBe(200);
});

test("the chosen address becomes the family's address on the host", async () => {
  await form({ email: "asha@example.com", family: "The Raos", address: "rao-family" });
  await operator("POST", "/admin/families/1/approve");
  await settle();
  expect(host.made[0].slug).toBe("rao-family");
  expect((await families())[0].url).toBe("https://rao-family.example.app");
});

test("addresses are tidied and suggested from the family's name", () => {
  expect(tidyAddress("  Raos.fambuddy.app ", "fambuddy.app")).toBe("raos");
  expect(tidyAddress("The Raos")).toBe("the-raos");
  expect(suggestAddress("The Raos")).toBe("raos");
  expect(suggestAddress("Müller & Söhne!!")).toBe("muller-sohne");
  expect(suggestAddress("a".repeat(50))).toBe("a".repeat(30));
});

test("the form's own script is valid JavaScript", async () => {
  const html = await (await signUp.app.request("/signup")).text();
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
  expect(() => new Function(script)).not.toThrow();
});
