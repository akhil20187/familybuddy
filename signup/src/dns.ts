// Web addresses for families (name.fambuddy.app): adding and removing their DNS records.
// Vercel for now, because that's where the domain is; another DNS provider only needs these two.

export type DnsRecord = { name: string; type: "CNAME" | "TXT"; value: string };

export interface Dns {
  add(record: DnsRecord): Promise<void>;
  /** Remove every record with one of these names (like "rao-7f3a"). */
  removeAll(names: string[]): Promise<void>;
}

export function vercelDns(opts: { token: string; domain: string; teamId?: string; apiUrl?: string }): Dns {
  const api = opts.apiUrl ?? "https://api.vercel.com";
  const team = opts.teamId ? `?teamId=${encodeURIComponent(opts.teamId)}` : "";
  const domain = encodeURIComponent(opts.domain);
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${api}${path}${team}`, {
      method,
      headers: { authorization: `Bearer ${opts.token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(`Vercel said: ${data?.error?.message ?? `HTTP ${res.status}`}`);
    return data;
  };
  return {
    async add(record) {
      await call("POST", `/v2/domains/${domain}/records`, { ...record, ttl: 60 });
    },
    async removeAll(names) {
      const { records = [] } = await call("GET", `/v4/domains/${domain}/records`);
      for (const r of records as { id: string; name: string }[]) {
        if (names.includes(r.name)) await call("DELETE", `/v2/domains/${domain}/records/${r.id}`);
      }
    },
  };
}
