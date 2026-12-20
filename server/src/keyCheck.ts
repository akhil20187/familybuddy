// Before an AI key is saved, it is tried once with its service: a one-word question to the
// cheapest model. That tells a mistyped key, or an account with no credit, apart from a good one,
// so the admin finds out on the setup screen and not in their first chat with Buddy.
import type { Provider } from "./ai.js";

export type KeyCheck = "ok" | "wrong_key" | "no_credit" | "unreachable";

type Service = { url: string; model: string; style: "anthropic" | "openai"; header: (key: string) => Record<string, string> };

/** Where each service answers, and the model the check asks (the cheapest, also Buddy's default). */
export const SERVICES: Record<Exclude<Provider, "local">, Service> = {
  claude: {
    url: "https://api.anthropic.com/v1/messages", model: "claude-haiku-5-5", style: "anthropic",
    header: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }),
  },
  openai: { url: "https://api.openai.com/v1/chat/completions", model: "gpt-6-luna", style: "openai", header: (key) => ({ authorization: `Bearer ${key}` }) },
  google: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", model: "gemini-3.8-flash", style: "openai",
    header: (key) => ({ authorization: `Bearer ${key}` }),
  },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", model: "anthropic/claude-haiku-5.5", style: "openai", header: (key) => ({ authorization: `Bearer ${key}` }) },
  sarvam: { url: "https://api.sarvam.ai/v1/chat/completions", model: "gemma4", style: "openai", header: (key) => ({ "api-subscription-key": key }) },
};

const NO_CREDIT = /credit|quota|billing|balance|insufficient|payment/i;
const BAD_KEY = /api[ _-]?key[^.]*(not valid|invalid)|invalid[^.]*api[ _-]?key|API_KEY_INVALID|unauthori[sz]ed|authentication/i;

/**
 * Try a key with its service. Only a clear "this key is wrong" or "no credit" stops it being
 * saved; anything unclear (a busy service, an unknown model name) counts as fine, so a good key
 * is never turned away by mistake.
 */
export async function checkKey(provider: Provider, key: string, urls: Partial<Record<Provider, string>> = {}): Promise<KeyCheck> {
  if (provider === "local") return "ok";
  const service = SERVICES[provider];
  const body = service.style === "anthropic"
    ? { model: service.model, max_tokens: 1, messages: [{ role: "user", content: "Hi" }] }
    : { model: service.model, max_tokens: 1, messages: [{ role: "user", content: "Hi" }] };
  let res: Response;
  try {
    res = await fetch(urls[provider] ?? service.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...service.header(key) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return "unreachable";
  }
  if (res.ok) return "ok";
  const text = await res.text().catch(() => "");
  if (res.status === 401 || res.status === 403) return NO_CREDIT.test(text) ? "no_credit" : "wrong_key";
  if (res.status === 402 || NO_CREDIT.test(text)) return "no_credit";
  if (res.status === 400 && BAD_KEY.test(text)) return "wrong_key"; // Google says a bad key this way
  if (res.status >= 500) return "unreachable";
  return "ok";
}
