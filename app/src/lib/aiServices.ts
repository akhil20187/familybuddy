// The AI services Buddy can use, shared by Me → AI model and the first-run setup.

export type Provider = "claude" | "openai" | "google" | "openrouter" | "sarvam" | "local";

export type AiService = {
  id: Provider;
  title: string;
  about: string;
  /** What the key box is called. */
  keyName?: string;
  /** Where to get a key, shown under the key box. */
  keyFrom?: string;
  /** The page to open for a key. */
  keyUrl?: string;
  /** Short steps for getting a key, for someone who has never done it. */
  keySteps?: string[];
  /** A one-line note for the first-run setup: cost, or why to pick it. */
  setupNote?: string;
  /** How this service's keys start, to catch a key pasted into the wrong box. */
  keyStart?: string;
};

export const AI_SERVICES: AiService[] = [
  {
    id: "claude", title: "Claude (Anthropic)", about: "Fast and smart. Messages go to Anthropic to be answered.",
    keyName: "Anthropic key", keyFrom: "console.anthropic.com", keyUrl: "https://console.anthropic.com/settings/keys",
    keySteps: ["Sign in or make an account.", "Add a little credit under Billing (US$5 lasts most families a long time).", "Open API keys, tap Create key, and copy it."],
    setupNote: "What Buddy works best with.", keyStart: "sk-ant-",
  },
  {
    id: "openai", title: "ChatGPT models (OpenAI)", about: "Messages go to OpenAI to be answered.",
    keyName: "OpenAI key", keyFrom: "platform.openai.com/api-keys", keyUrl: "https://platform.openai.com/api-keys",
    keySteps: ["Sign in with your ChatGPT account, or make one.", "Add a little credit under Billing. A ChatGPT Plus plan doesn't count.", "Tap Create new secret key and copy it."],
    setupNote: "Separate from a ChatGPT Plus plan.", keyStart: "sk-",
  },
  {
    id: "google", title: "Gemini (Google)", about: "Messages go to Google to be answered.",
    keyName: "Google Gemini key", keyFrom: "aistudio.google.com/apikey", keyUrl: "https://aistudio.google.com/apikey",
    keySteps: ["Sign in with your Google account.", "Tap Create API key.", "Copy the key."],
    setupNote: "Has a free allowance to start with.", keyStart: "AIza",
  },
  {
    id: "openrouter", title: "OpenRouter", about: "One key for hundreds of models. Messages go to OpenRouter.",
    keyName: "OpenRouter key", keyFrom: "openrouter.ai/keys", keyUrl: "https://openrouter.ai/keys",
    keySteps: ["Sign in or make an account.", "Add a little credit under Credits.", "Tap Create key and copy it."],
    setupNote: "One key, many models.", keyStart: "sk-or-",
  },
  {
    id: "sarvam", title: "Sarvam", about: "Made in India, good with Indian languages. Messages go to Sarvam.",
    keyName: "Sarvam key", keyFrom: "dashboard.sarvam.ai", keyUrl: "https://dashboard.sarvam.ai",
    keySteps: ["Sign in or make an account.", "Open API keys.", "Make a key and copy it."],
    setupNote: "Made in India, good with Indian languages.",
  },
  { id: "local", title: "Local model", about: "Runs on your own computer, so messages stay home. Slower." },
];
