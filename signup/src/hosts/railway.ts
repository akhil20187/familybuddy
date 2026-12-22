// Railway as the host: each family gets its own Railway project, made from the published
// Family Buddy template, in a workspace kept only for families.
// Uses Railway's public API: https://docs.railway.com/integrations/api
import type { Dns } from "../dns.js";
import type { Host, MadeFamily, NewFamily } from "./types.js";

export type RailwayOptions = {
  /** A workspace token for the families' workspace (Workspace settings → Tokens). */
  token: string;
  workspaceId: string;
  /**
   * The template's code, from its railway.com/new/template/<code> address, or its id
   * (from railway.com/workspace/templates/<id>) for a template that isn't published yet.
   */
  templateCode: string;
  /** Optional: give each family name.<familyDomain> instead of a *.up.railway.app address. */
  familyDomain?: string;
  /**
   * Staging only: run families on this image tag (like "staging", the newest build from the staging branch)
   * instead of the released version the template names.
   */
  imageTag?: string;
  /** Put in front of each Railway project's name, like "staging-" (so: staging-family-raos). */
  projectPrefix?: string;
  dns?: Dns;
  apiUrl?: string;
  /** How long to wait for steps; shorter in the checks. */
  waits?: { workflowMs: number; readyMs: number; pollMs: number };
};

/** Each server setting the template asks for, as Railway's template config holds it. */
type TemplateVariable = { defaultValue?: string; value?: string; description?: string; isOptional?: boolean };
type TemplateService = { name?: string; source?: { image?: string }; variables?: Record<string, TemplateVariable | null> };
type TemplateConfig = { services?: Record<string, TemplateService> } & Record<string, unknown>;

export class RailwayError extends Error {}

export function railwayHost(opts: RailwayOptions): Host & {
  /** The template's config with a family's settings filled in. Exported for the checks. */
  prepareConfig: (config: TemplateConfig, family: NewFamily, publicUrl?: string) => TemplateConfig;
} {
  const api = opts.apiUrl ?? "https://backboard.railway.com/graphql/v2";
  const waits = opts.waits ?? { workflowMs: 10 * 60_000, readyMs: 15 * 60_000, pollMs: 5_000 };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const res = await fetch(api, {
      method: "POST",
      headers: { authorization: `Bearer ${opts.token}`, "content-type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const body = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[] };
    if (!res.ok || body.errors?.length || !body.data) {
      const why = body.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`;
      throw new RailwayError(`Railway said: ${why}`);
    }
    return body.data;
  }

  /**
   * The template as published, with this family's settings filled in. ADMIN_PASSWORD is taken
   * out: the family's admin picks their own password from the one-time sign-in link instead.
   */
  function prepareConfig(config: TemplateConfig, family: NewFamily, publicUrl?: string): TemplateConfig {
    const copy: TemplateConfig = JSON.parse(JSON.stringify(config));
    const services = Object.values(copy.services ?? {});
    const server = services.find((s) => s.name === "server");
    if (!server) throw new RailwayError("The template has no service called server.");
    server.variables ??= {};
    delete server.variables.ADMIN_PASSWORD;
    // Staging: the Family Buddy images (server and bot) on another tag, such as the newest build.
    if (opts.imageTag) {
      for (const service of services) {
        const image = service.source?.image;
        if (image && /\/familybuddy-(server|bot)(:|$)/.test(image)) service.source!.image = image.replace(/(:[^/:]*)?$/, `:${opts.imageTag}`);
      }
    }
    const settings = { ...family.serverSettings, ...(publicUrl ? { PUBLIC_URL: publicUrl } : {}) };
    for (const [key, value] of Object.entries(settings)) {
      server.variables[key] = { ...(server.variables[key] ?? { isOptional: true }), value };
    }
    // Like Railway's own CLI: every other setting takes the template's default value.
    const missing: string[] = [];
    for (const service of services) {
      for (const [key, variable] of Object.entries(service.variables ?? {})) {
        if (!variable || variable.value !== undefined) continue;
        if (variable.defaultValue) variable.value = variable.defaultValue;
        else if (!variable.isOptional) missing.push(`${service.name}.${key}`);
      }
    }
    if (missing.length) {
      // Field names only (never values), to see how this template stores its settings.
      const shapes = services.map((s) => `${s.name}: ${Object.entries(s.variables ?? {}).map(([k, v]) => `${k}{${Object.keys(v ?? {}).join(",")}}`).join(" ")}`);
      console.error("Template settings without values. Fields seen:", shapes.join(" | "));
      throw new RailwayError(`The template needs a value for ${missing.join(", ")}.`);
    }
    return copy;
  }

  async function waitForWorkflow(workflowId: string) {
    const until = Date.now() + waits.workflowMs;
    while (Date.now() < until) {
      const { workflowStatus } = await gql<{ workflowStatus: { status: string; error: string | null } }>(
        `query ($workflowId: String!) { workflowStatus(workflowId: $workflowId) { status error } }`,
        { workflowId },
      );
      const status = workflowStatus.status.toLowerCase();
      if (status === "complete") return;
      if (status === "error") throw new RailwayError(`Railway couldn't finish making it: ${workflowStatus.error || "no reason given"}`);
      await sleep(waits.pollMs);
    }
    throw new RailwayError("Railway took too long to make it.");
  }

  async function serverOf(projectId: string) {
    const { project } = await gql<{
      project: { environments: { edges: { node: { id: string; name: string } }[] }; services: { edges: { node: { id: string; name: string } }[] } };
    }>(
      `query ($id: String!) { project(id: $id) {
         environments { edges { node { id name } } }
         services { edges { node { id name } } } } }`,
      { id: projectId },
    );
    const environmentId = (project.environments.edges.find((e) => e.node.name === "production") ?? project.environments.edges[0])?.node.id;
    const serviceId = project.services.edges.find((e) => e.node.name === "server")?.node.id;
    if (!environmentId || !serviceId) throw new RailwayError("The new project has no server service.");
    return { environmentId, serviceId };
  }

  async function railwayDomain(projectId: string, environmentId: string, serviceId: string) {
    const ask = () =>
      gql<{ domains: { serviceDomains: { domain: string }[] } }>(
        `query ($projectId: String!, $environmentId: String!, $serviceId: String!) {
           domains(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId) { serviceDomains { domain } } }`,
        { projectId, environmentId, serviceId },
      );
    let found = (await ask()).domains.serviceDomains[0]?.domain;
    if (!found) {
      // The template should make one; if it didn't, make it here.
      const made = await gql<{ serviceDomainCreate: { domain: string } }>(
        `mutation ($input: ServiceDomainCreateInput!) { serviceDomainCreate(input: $input) { domain } }`,
        { input: { serviceId, environmentId } },
      );
      found = made.serviceDomainCreate.domain;
    }
    return found;
  }

  async function addFamilyDomain(family: NewFamily, ids: { projectId: string; environmentId: string; serviceId: string }) {
    const domain = `${family.slug}.${opts.familyDomain}`;
    const { customDomainCreate } = await gql<{
      customDomainCreate: { status: { verificationToken: string | null; dnsRecords: { hostlabel: string; requiredValue: string }[] } };
    }>(
      `mutation ($input: CustomDomainCreateInput!) { customDomainCreate(input: $input) {
         status { verificationToken dnsRecords { hostlabel requiredValue } } } }`,
      { input: { ...ids, domain } },
    );
    const { verificationToken, dnsRecords } = customDomainCreate.status;
    for (const r of dnsRecords) await opts.dns!.add({ name: r.hostlabel || family.slug, type: "CNAME", value: r.requiredValue });
    if (verificationToken) {
      // Railway sometimes gives the token with "railway-verify=" already in front.
      const token = verificationToken.replace(/^railway-verify=/, "");
      await opts.dns!.add({ name: `_railway-verify.${family.slug}`, type: "TXT", value: `railway-verify=${token}` });
    }
    return `https://${domain}`;
  }

  async function setPublicUrl(ids: { projectId: string; environmentId: string; serviceId: string }, url: string) {
    await gql(`mutation ($input: VariableUpsertInput!) { variableUpsert(input: $input) }`, {
      input: { ...ids, name: "PUBLIC_URL", value: url },
    });
  }

  async function answers(url: string, ready: (url: string) => Promise<boolean>, ms: number) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await ready(url).catch(() => false)) return true;
      await sleep(waits.pollMs);
    }
    return false;
  }

  return {
    name: "Railway",
    prepareConfig,

    async create(family, onRef, ready): Promise<MadeFamily> {
      const byId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(opts.templateCode);
      const { template } = await gql<{ template: { id: string; serializedConfig: TemplateConfig } }>(
        byId
          ? `query ($id: String!) { template(id: $id) { id serializedConfig } }`
          : `query ($code: String!) { template(code: $code) { id serializedConfig } }`,
        byId ? { id: opts.templateCode } : { code: opts.templateCode },
      );
      const withDomain = Boolean(opts.familyDomain && opts.dns);
      const familyUrl = withDomain ? `https://${family.slug}.${opts.familyDomain}` : undefined;
      const { templateDeployV2 } = await gql<{ templateDeployV2: { projectId: string; workflowId: string | null } }>(
        `mutation ($input: TemplateDeployV2Input!) { templateDeployV2(input: $input) { projectId workflowId } }`,
        { input: { templateId: template.id, workspaceId: opts.workspaceId, serializedConfig: prepareConfig(template.serializedConfig, family, familyUrl) } },
      );
      const projectId = templateDeployV2.projectId;
      await onRef(projectId);
      if (templateDeployV2.workflowId) await waitForWorkflow(templateDeployV2.workflowId);
      await gql(`mutation ($id: String!, $input: ProjectUpdateInput!) { projectUpdate(id: $id, input: $input) { id } }`, {
        id: projectId,
        input: { name: `${opts.projectPrefix ?? ""}family-${family.slug}` },
      });
      const ids = { projectId, ...(await serverOf(projectId)) };
      const fallback = `https://${await railwayDomain(projectId, ids.environmentId, ids.serviceId)}`;
      if (withDomain) {
        try {
          const url = await addFamilyDomain(family, ids);
          if (await answers(url, ready, waits.readyMs)) return { ref: projectId, url };
        } catch (problem) {
          console.error(`Couldn't give ${family.slug} its own address, using Railway's:`, (problem as Error).message);
        }
        // The family address didn't come up in time: use Railway's address instead.
        await setPublicUrl(ids, fallback);
      }
      if (!(await answers(fallback, ready, waits.readyMs))) throw new RailwayError("It was made, but it isn't answering yet.");
      return { ref: projectId, url: fallback };
    },

    async changeServerSetting(ref, url, key, value, ready) {
      const ids = { projectId: ref, ...(await serverOf(ref)) };
      // Railway restarts the server with the new setting by itself.
      await gql(`mutation ($input: VariableUpsertInput!) { variableUpsert(input: $input) }`, { input: { ...ids, name: key, value } });
      if (!(await answers(url, ready, waits.readyMs))) throw new RailwayError("The setting was changed, but it isn't answering yet.");
    },

    async remove(ref, slug) {
      await gql(`mutation ($id: String!) { projectDelete(id: $id) }`, { id: ref });
      if (opts.familyDomain && opts.dns) await opts.dns.removeAll([slug, `_railway-verify.${slug}`]);
    },
  };
}
