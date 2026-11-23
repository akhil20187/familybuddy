// Talking to the family's server. On the web the app is served by that same server,
// so the address is empty; while developing it comes from .env.development.
const BASE = process.env.EXPO_PUBLIC_SERVER_URL ?? "";

export type Me = { id: string; name: string; username: string; role: "admin" | "member" };
export type Message = { id: number; sender: "me" | "buddy"; text: string; createdAt: string };
export type ListSummary = { name: string; count: number; done: number; archived: boolean };
export type ListItem = {
  name: string;
  due: string | null;
  added: string | null;
  by: string | null;
  fields?: Record<string, string>;
  /** Set when ticked off: who and when. */
  done?: { by: string | null; at: string } | null;
  /** Set when tidied away into the list's history. */
  archived?: string | null;
  /** Groceries only: the shop section. */
  section?: string | null;
};
export type Person = { id: string; name: string; username: string; role: "admin" | "member"; joinedAt: string };
export type AiChoice = {
  provider: "claude" | "sarvam" | "local" | null;
  model: string;
  keys: { claude: string | null; sarvam: string | null };
  ready: boolean;
};
export type Invite = { code: string; status: "open" | "used" | "expired"; expiresAt: string; usedBy: string | null };

export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: "include",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON (for example a crash page): keep going with no details.
  }
  if (!res.ok) throw new ApiError(res.status, json?.error ?? json?.message ?? "Something went wrong.", json);
  return json as T;
}

export const api = {
  me: () => call<Me>("GET", "/api/me"),
  signIn: (username: string, password: string) =>
    call("POST", "/api/auth/sign-in/username", { username: username.trim().toLowerCase(), password }),
  signOut: () => call("POST", "/api/auth/sign-out", {}),
  checkInvite: (code: string) => call<{ valid: boolean }>("GET", `/api/join/${encodeURIComponent(code)}`),
  join: (code: string, name: string, username: string, password: string) =>
    call<{ me: Me }>("POST", "/api/join", { code, name, username, password }),
  messages: () => call<Message[]>("GET", "/api/messages"),
  send: (text: string) => call<{ mine: Message; reply: Message | null }>("POST", "/api/messages", { text }),
  makeInvite: () => call<{ code: string; link: string; expiresAt: string }>("POST", "/api/invites"),
  invites: () => call<Invite[]>("GET", "/api/invites"),
  lists: () => call<ListSummary[]>("GET", "/api/lists"),
  list: (name: string) => call<{ name: string; items: ListItem[] }>("GET", `/api/lists/${encodeURIComponent(name)}`),
  addToList: (name: string, text: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/items`, { text }),
  tickOff: (name: string, item: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/done`, { item }),
  editItem: (name: string, item: string, text: string) =>
    call("POST", `/api/lists/${encodeURIComponent(name)}/edit`, { item, text }),
  deleteItem: (name: string, item: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/delete`, { item }),
  untick: (name: string, item: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/undo`, { item }),
  archiveBought: (name: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/archive-bought`, {}),
  clearList: (name: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/clear`, {}),
  archiveList: (name: string, archived: boolean) =>
    call("POST", `/api/lists/${encodeURIComponent(name)}/archive`, { archived }),
  family: () => call<Person[]>("GET", "/api/family"),
  notes: () => call<{ notes: string[] }>("GET", "/api/notes"),
  ai: () => call<AiChoice>("GET", "/api/ai"),
  saveAi: (provider: string, model: string, key: string) => call<AiChoice>("PUT", "/api/ai", { provider, model, key }),
  changePassword: (currentPassword: string, newPassword: string) =>
    call("POST", "/api/auth/change-password", { currentPassword, newPassword, revokeOtherSessions: true }),
};
