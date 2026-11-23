// Talking to the family's server. On the web the app is served by that same server,
// so the address is empty; while developing it comes from .env.development.
const BASE = process.env.EXPO_PUBLIC_SERVER_URL ?? "";

export type Me = { id: string; name: string; username: string; role: "admin" | "member" };
export type Message = { id: number; sender: "me" | "buddy"; text: string; createdAt: string };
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
  const json = text ? JSON.parse(text) : null;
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
};
