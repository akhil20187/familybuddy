import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Dns, DnsRecord } from "../src/dns.js";
import { railwayHost } from "../src/hosts/railway.js";

// The published template, roughly as Railway hands it back.
const TEMPLATE = {
  services: {
    s1: {
      name: "server",
      source: { image: "ghcr.io/akhil20187/familybuddy-server:1.0.0" },
      variables: {
        ADMIN_USERNAME: { defaultValue: "admin", isOptional: false },
        ADMIN_PASSWORD: { defaultValue: "", isOptional: false, description: "The password you'll sign in with" },
        AUTH_SECRET: { defaultValue: '${{secret(64, "abcdef0123456789")}}' },
        PUBLIC_URL: { defaultValue: "https://${{RAILWAY_PUBLIC_DOMAIN}}" },
      },
    },
    s2: { name: "bot", source: { image: "ghcr.io/akhil20187/familybuddy-bot:1.0.0" }, variables: { FIRECRAWL_API_KEY: { defaultValue: "", isOptional: true }, PORT: { defaultValue: "8787" } } },
    s3: { name: "Postgres", variables: {} },
  },
};

type Call = { query: string; variables: any; auth: string };
let calls: Call[];
let api: http.Server;
let url: string;
let workflow: { status: string; error: string | null };
let verifyToken: string;

beforeEach(async () => {
  calls = [];
  workflow = { status: "Complete", error: null };
  verifyToken = "tok123";
  api = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const { query, variables } = JSON.parse(body);
      calls.push({ query, variables, auth: String(req.headers.authorization) });
      const answer = (data: unknown) => res.end(JSON.stringify({ data }));
      if (query.includes("template(code") || query.includes("template(id")) return answer({ template: { id: "tmpl-1", serializedConfig: TEMPLATE } });
      if (query.includes("templateDeployV2")) return answer({ templateDeployV2: { projectId: "proj-1", workflowId: "wf-1" } });
      if (query.includes("workflowStatus")) return answer({ workflowStatus: workflow });
      if (query.includes("projectUpdate")) return answer({ projectUpdate: { id: "proj-1" } });
      if (query.includes("project(id")) {
        return answer({
          project: {
            environments: { edges: [{ node: { id: "env-1", name: "production" } }] },
            services: { edges: [{ node: { id: "svc-bot", name: "bot" } }, { node: { id: "svc-server", name: "server" } }] },
          },
        });
      }
      if (query.includes("domains(")) return answer({ domains: { serviceDomains: [{ domain: "server-abc.up.railway.app" }] } });
      if (query.includes("customDomainCreate")) {
        return answer({ customDomainCreate: { status: { verificationToken: verifyToken, dnsRecords: [{ hostlabel: "raos-1a2b", requiredValue: "xyz.up.railway.app" }] } } });
      }
      if (query.includes("variableUpsert")) return answer({ variableUpsert: true });
      if (query.includes("projectDelete")) return answer({ projectDelete: true });
      res.end(JSON.stringify({ errors: [{ message: "unknown query" }] }));
    });
  });
  await new Promise<void>((r) => api.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(api.address() as AddressInfo).port}/graphql/v2`;
});
afterEach(() => new Promise<void>((r) => api.close(() => r())));

const FAMILY = { slug: "raos-1a2b", familyName: "The Raos", serverSettings: { ADMIN_SETUP_CODE: "c".repeat(64) } };
const waits = { workflowMs: 2000, readyMs: 200, pollMs: 10 };
const opts = () => ({ token: "railway-token", workspaceId: "ws-families", templateCode: "AbC123", apiUrl: url, waits });

function fakeDns(): Dns & { records: DnsRecord[]; removed: string[][] } {
  const dns = { records: [] as DnsRecord[], removed: [] as string[][] };
  return { ...dns, add: async (r) => void dns.records.push(r), removeAll: async (n) => void dns.removed.push(n), get records() { return dns.records; }, get removed() { return dns.removed; } };
}

test("the family's settings go in, and ADMIN_PASSWORD is taken out", () => {
  const host = railwayHost(opts());
  const config = host.prepareConfig(TEMPLATE, FAMILY);
  const server = (config.services as any).s1.variables;
  expect(server.ADMIN_PASSWORD).toBeUndefined();
  expect(server.ADMIN_SETUP_CODE).toMatchObject({ value: "c".repeat(64) });
  expect(server.ADMIN_USERNAME.value).toBe("admin");
  expect(server.AUTH_SECRET.value).toBe('${{secret(64, "abcdef0123456789")}}');
  expect((config.services as any).s2.variables.FIRECRAWL_API_KEY.value).toBeUndefined();
  // The template itself is left as it was.
  expect((TEMPLATE.services.s1.variables as any).ADMIN_SETUP_CODE).toBeUndefined();
});

test("every setting the template is missing is named at once", () => {
  const broken = JSON.parse(JSON.stringify(TEMPLATE));
  broken.services.s3 = { name: "Postgres", variables: { PGDATA: { isOptional: false }, PGPORT: { isOptional: false } } };
  expect(() => railwayHost(opts()).prepareConfig(broken, FAMILY)).toThrow("Postgres.PGDATA, Postgres.PGPORT");
});

test("a template that isn't published yet can be named by its id", async () => {
  const host = railwayHost({ ...opts(), templateCode: "0ce5867b-1f6e-409b-aba0-942e12136a57" });
  await host.create({ slug: "raos", familyName: "Raos", serverSettings: {} }, async () => {}, async () => true);
  const lookup = calls.find((c) => c.query.includes("template("));
  expect(lookup?.query).toContain("template(id");
  expect(lookup?.variables).toEqual({ id: "0ce5867b-1f6e-409b-aba0-942e12136a57" });
});

test("a family is made from the template in the families' workspace", async () => {
  const refs: string[] = [];
  const asked: string[] = [];
  const made = await railwayHost(opts()).create(FAMILY, async (ref) => void refs.push(ref), async (u) => (asked.push(u), true));
  expect(made).toEqual({ ref: "proj-1", url: "https://server-abc.up.railway.app" });
  expect(refs).toEqual(["proj-1"]);
  expect(asked).toEqual(["https://server-abc.up.railway.app"]);
  expect(calls.every((c) => c.auth === "Bearer railway-token")).toBe(true);
  const deploy = calls.find((c) => c.query.includes("templateDeployV2"))!.variables.input;
  expect(deploy).toMatchObject({ templateId: "tmpl-1", workspaceId: "ws-families" });
  expect(deploy.serializedConfig.services.s1.variables.ADMIN_SETUP_CODE.value).toBe("c".repeat(64));
  expect(calls.find((c) => c.query.includes("projectUpdate"))!.variables.input).toEqual({ name: "family-raos-1a2b" });
});

test("when Railway can't finish, the ref is already saved so it can be removed", async () => {
  workflow = { status: "Error", error: "volume quota reached" };
  const refs: string[] = [];
  await expect(railwayHost(opts()).create(FAMILY, async (ref) => void refs.push(ref), async () => true)).rejects.toThrow(
    "volume quota reached",
  );
  expect(refs).toEqual(["proj-1"]);
});

test("a family address on fambuddy.app gets its DNS records", async () => {
  const dns = fakeDns();
  const made = await railwayHost({ ...opts(), familyDomain: "fambuddy.app", dns }).create(FAMILY, async () => {}, async () => true);
  expect(made.url).toBe("https://raos-1a2b.fambuddy.app");
  expect(dns.records).toEqual([
    { name: "raos-1a2b", type: "CNAME", value: "xyz.up.railway.app" },
    { name: "_railway-verify.raos-1a2b", type: "TXT", value: "railway-verify=tok123" },
  ]);
  const deploy = calls.find((c) => c.query.includes("templateDeployV2"))!.variables.input;
  expect(deploy.serializedConfig.services.s1.variables.PUBLIC_URL.value).toBe("https://raos-1a2b.fambuddy.app");
  expect(calls.find((c) => c.query.includes("customDomainCreate"))!.variables.input).toEqual({
    projectId: "proj-1", environmentId: "env-1", serviceId: "svc-server", domain: "raos-1a2b.fambuddy.app",
  });
});

test("Railway's token that already starts with railway-verify= isn't doubled", async () => {
  verifyToken = "railway-verify=tok123";
  const dns = fakeDns();
  await railwayHost({ ...opts(), familyDomain: "fambuddy.app", dns }).create(FAMILY, async () => {}, async () => true);
  expect(dns.records).toContainEqual({ name: "_railway-verify.raos-1a2b", type: "TXT", value: "railway-verify=tok123" });
});

test("if the family address doesn't come up, Railway's own address is used", async () => {
  const dns = fakeDns();
  const made = await railwayHost({ ...opts(), familyDomain: "fambuddy.app", dns }).create(
    FAMILY,
    async () => {},
    async (u) => u.includes("railway.app"),
  );
  expect(made.url).toBe("https://server-abc.up.railway.app");
  expect(calls.find((c) => c.query.includes("variableUpsert"))!.variables.input).toMatchObject({
    name: "PUBLIC_URL", value: "https://server-abc.up.railway.app", serviceId: "svc-server",
  });
});

test("removing deletes the project and the family's DNS records", async () => {
  const dns = fakeDns();
  await railwayHost({ ...opts(), familyDomain: "fambuddy.app", dns }).remove("proj-1", "raos-1a2b");
  expect(calls.find((c) => c.query.includes("projectDelete"))!.variables).toEqual({ id: "proj-1" });
  expect(dns.removed).toEqual([["raos-1a2b", "_railway-verify.raos-1a2b"]]);
});

test("staging: families run the newest build and their projects are marked staging", async () => {
  const host = railwayHost({ ...opts(), imageTag: "latest", projectPrefix: "staging-" });
  const config = host.prepareConfig(TEMPLATE, FAMILY) as any;
  expect(config.services.s1.source.image).toBe("ghcr.io/akhil20187/familybuddy-server:latest");
  expect(config.services.s2.source.image).toBe("ghcr.io/akhil20187/familybuddy-bot:latest");
  await host.create(FAMILY, async () => {}, async () => true);
  expect(calls.find((c) => c.query.includes("projectUpdate"))!.variables.input).toEqual({ name: "staging-family-raos-1a2b" });
});

test("production: families keep the released version the template names", () => {
  const config = railwayHost(opts()).prepareConfig(TEMPLATE, FAMILY) as any;
  expect(config.services.s1.source.image).toBe("ghcr.io/akhil20187/familybuddy-server:1.0.0");
});
