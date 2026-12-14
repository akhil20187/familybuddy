// Admin only: which AI model Buddy uses, and its key. Keys are never shown again after saving.
import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type AiChoice, type Effort } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Field, Page, styles } from "@/lib/ui";

type Provider = "claude" | "openai" | "google" | "openrouter" | "sarvam" | "local";

type ModelChoice = { id: string; title: string; about: string };
// Models to pick from, per service. The first is the default (what Buddy uses when none is picked).
// Any other model can still be typed by name with "Another model".
const MODELS: Record<Provider, ModelChoice[]> = {
  claude: [
    { id: "claude-haiku-5-5", title: "Haiku 5.5", about: "Fastest and cheapest. Good for everyday family chat." },
    { id: "claude-sonnet-5-5", title: "Sonnet 5.5", about: "Smarter, a little slower and costs more." },
    { id: "claude-opus-5-5", title: "Opus 5.5", about: "Smartest. Slowest and costs the most." },
  ],
  openai: [
    { id: "gpt-6-luna", title: "GPT-6 Luna", about: "Fast and cheap. Good for everyday family chat." },
    { id: "gpt-6.2-sol", title: "GPT-6.2 Sol", about: "Smarter, a little slower and costs more." },
    { id: "gpt-6.3-astra", title: "GPT-6.3 Astra", about: "Smartest. Slowest and costs the most." },
  ],
  google: [
    { id: "gemini-3.8-flash", title: "Gemini 3.8 Flash", about: "Fast and cheap. Good for everyday family chat." },
    { id: "gemini-4-hydrogen", title: "Gemini 4 Hydrogen", about: "Smarter, a little slower and costs more." },
    { id: "gemini-4-neon", title: "Gemini 4 Neon", about: "Smartest of these. Costs the most." },
  ],
  openrouter: [
    { id: "anthropic/claude-haiku-5.5", title: "Claude Haiku 5.5", about: "By Anthropic. Fast and cheap." },
    { id: "openai/gpt-6-luna", title: "GPT-6 Luna", about: "By OpenAI. Fast and cheap." },
    { id: "google/gemini-3.8-flash", title: "Gemini 3.8 Flash", about: "By Google. Fast and cheap." },
    { id: "deepseek/deepseek-v4.1-flash", title: "DeepSeek V4.1 Flash", about: "By DeepSeek. Very cheap." },
    { id: "anthropic/claude-opus-5.5", title: "Claude Opus 5.5", about: "By Anthropic. Smartest here; costs the most." },
  ],
  sarvam: [
    { id: "gemma4", title: "Gemma 4", about: "Quick, and reliably looks things up." },
    { id: "sarvam-105b", title: "Sarvam 105B", about: "Sarvam's own big model. Slower." },
  ],
  local: [
    { id: "lfm3", title: "LFM3", about: "Small and quick (about 1 GB). Can't see pictures." },
    { id: "qwen3.5:4b", title: "Qwen 3.5 4B", about: "A bit cleverer, slower. Fetch it first with Ollama." },
    { id: "gemma3", title: "Gemma 3", about: "Can see pictures. Fetch it first with Ollama." },
  ],
};

// keyName: what the key box is called. keyFrom: where to get a key, shown under the key box.
const CHOICES: { id: Provider; title: string; about: string; keyName?: string; keyFrom?: string }[] = [
  { id: "claude", title: "Claude (Anthropic)", about: "Fast and smart. Messages go to Anthropic to be answered.", keyName: "Anthropic key", keyFrom: "console.anthropic.com" },
  { id: "openai", title: "ChatGPT models (OpenAI)", about: "Messages go to OpenAI to be answered.", keyName: "OpenAI key", keyFrom: "platform.openai.com/api-keys" },
  { id: "google", title: "Gemini (Google)", about: "Messages go to Google to be answered.", keyName: "Google Gemini key", keyFrom: "aistudio.google.com/apikey" },
  { id: "openrouter", title: "OpenRouter", about: "One key for hundreds of models. Messages go to OpenRouter.", keyName: "OpenRouter key", keyFrom: "openrouter.ai/keys" },
  { id: "sarvam", title: "Sarvam", about: "Made in India, good with Indian languages. Messages go to Sarvam.", keyName: "Sarvam key", keyFrom: "dashboard.sarvam.ai" },
  { id: "local", title: "Local model", about: "Runs on your own computer, so messages stay home. Slower." },
];

// How hard the model thinks before it answers. More thinking: better at tricky asks, slower, costs more.
const EFFORT_CHOICES: { id: Effort; title: string; about: string }[] = [
  { id: "", title: "Default", about: "The model decides how long to think. A good start." },
  { id: "low", title: "Low", about: "Quickest and cheapest. Fine for everyday lists and reminders." },
  { id: "medium", title: "Medium", about: "A balance of speed and care." },
  { id: "high", title: "High", about: "Thinks longest. Best for tricky planning; slower and costs more." },
];

export default function Ai() {
  const { me } = useSession();
  const [current, setCurrent] = useState<AiChoice | null>(null);
  const [provider, setProvider] = useState<Provider>("claude");
  const [model, setModel] = useState("");
  const [key, setKey] = useState("");
  const [fileProvider, setFileProvider] = useState<"same" | "claude">("same");
  const [fileKey, setFileKey] = useState("");
  const [voice, setVoice] = useState<"browser" | "sarvam">("browser");
  const [voiceKey, setVoiceKey] = useState("");
  const [effort, setEffort] = useState<Effort>("");
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .ai()
      .then((ai) => {
        setCurrent(ai);
        if (ai.provider) setProvider(ai.provider);
        setModel(ai.model);
        setFileProvider(ai.fileProvider ?? "same");
        setVoice(ai.voice ?? "browser");
        setEffort(ai.effort ?? "");
      })
      .catch((p) => setError((p as Error).message));
  }, []);

  if (me && me.role !== "admin") return <Redirect href="/me" />;

  async function save() {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      setCurrent(await api.saveAi(provider, model, key, fileProvider, fileKey, voice, voiceKey, effort));
      setKey("");
      setFileKey("");
      setSaved(true);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const choice = CHOICES.find((c) => c.id === provider)!;
  const savedKey = provider === "local" ? null : current?.keys[provider] ?? null;

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 20 }} keyboardShouldPersistTaps="handled">
        <BackLink label="Me" fallback="/me" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>AI model</Text>
          <Text style={styles.body}>
            {current?.provider
              ? `Buddy is using ${CHOICES.find((c) => c.id === current.provider)?.title}${current.model ? ` (${current.model})` : ""}.`
              : "Not picked here yet, so Buddy uses what its own settings file says."}
          </Text>
        </View>
        {current && !current.ready ? (
          <ErrorText>The server's DATA_KEY setting is missing, so keys can't be saved safely yet.</ErrorText>
        ) : null}

        <Dropdown
          label="Service"
          options={CHOICES.map((c) => ({ ...c, badge: c.id !== "local" && current?.keys[c.id] ? "Key saved" : undefined }))}
          value={provider}
          onChange={(id) => {
            setProvider(id);
            setModel(id === current?.provider ? current.model : "");
            setKey("");
          }}
        />

        <View style={{ gap: 16 }}>
          {provider !== "local" ? (
            <View style={{ gap: 6 }}>
              <Field
                label={choice.keyName ?? "Key"}
                value={key}
                onChangeText={setKey}
                secureTextEntry
                placeholder={savedKey ? "Saved. Paste a new key only to replace it" : `Paste your ${choice.keyName ?? "key"} here`}
              />
              <Text style={styles.rowMeta}>
                {savedKey
                  ? `✓ Saved (ends in ${savedKey.replace("…", "")}). Each service keeps its own key.`
                  : `Get one at ${choice.keyFrom}. Each service keeps its own key.`}
              </Text>
            </View>
          ) : null}
          <ModelPicker key={provider} models={MODELS[provider]} value={model} onChange={setModel}
            hint={provider === "openrouter" ? "Any model listed at openrouter.ai/models, like meta/muse-ember-1.1. Pick one that can use tools." : undefined} />
        </View>

        {provider !== "local" ? (
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Thinking</Text>
            <View style={s.segments} accessibilityRole="radiogroup">
              {EFFORT_CHOICES.map((e) => (
                <Pressable key={e.id || "default"} accessibilityRole="radio" aria-checked={effort === e.id} onPress={() => setEffort(e.id)} style={[s.segment, effort === e.id && s.segmentOn]}>
                  <Text style={[s.segmentText, effort === e.id && s.segmentTextOn]}>{e.title}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.rowMeta}>{EFFORT_CHOICES.find((e) => e.id === effort)?.about}</Text>
          </View>
        ) : null}

        <Pressable accessibilityRole="button" aria-expanded={more} onPress={() => setMore(!more)} style={s.moreRow}>
          <Text style={s.moreText}>More settings</Text>
          <Text style={s.chevron}>{more ? "⌃" : "⌄"}</Text>
        </Pressable>

        {more ? (
        <>
        <View style={{ gap: 8 }}>
          <Text style={styles.label}>Reading uploaded photos and PDFs</Text>
          <Text style={styles.rowMeta}>
            Grid timetable PDFs are read exactly on your own server, with no AI. Photos and other files need a model: Claude reads them far better than a small local one.
          </Text>
          <View style={s.card} accessibilityRole="radiogroup">
            {([
              ["same", "Same as chat", "Files stay with the model you picked above."],
              ["claude", "Claude", "Only uploaded files go to Anthropic; chat stays as above."],
            ] as const).map(([id, title, about], i) => (
              <Pressable key={id} accessibilityRole="radio" aria-checked={fileProvider === id} onPress={() => setFileProvider(id)} style={[s.choice, i > 0 && s.divider]}>
                <View style={[s.radio, fileProvider === id && s.radioOn]}>{fileProvider === id ? <View style={s.dot} /> : null}</View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.choiceTitle}>{title}</Text>
                  <Text style={s.choiceAbout}>{about}</Text>
                </View>
              </Pressable>
            ))}
          </View>
          {fileProvider === "claude" && provider !== "claude" ? (
            <Field
              label={current?.keys.claude ? `Claude key (saved, ending ${current.keys.claude.replace("…", "")})` : "Claude key"}
              value={fileKey}
              onChangeText={setFileKey}
              secureTextEntry
              placeholder={current?.keys.claude ? "Leave empty to keep the saved key" : "Paste your Claude key here"}
            />
          ) : null}
        </View>

        <View style={{ gap: 8 }}>
          <Text style={styles.label}>The Speak button</Text>
          <Text style={styles.rowMeta}>
            Tap Speak, talk, tap again to stop, and your words appear in the box. Sarvam understands Indian English and Hindi much better than the browser does.
          </Text>
          <View style={s.card} accessibilityRole="radiogroup">
            {([
              ["browser", "The browser's own", "Free. Works in Chrome and Safari; less good with Indian accents."],
              ["sarvam", "Sarvam", "Understands Telugu, Hindi and English, and writes it in English letters (\"repu dance class eppudu?\"). What you say is sent to Sarvam. Needs a Sarvam key."],
            ] as const).map(([id, title, about], i) => (
              <Pressable key={id} accessibilityRole="radio" aria-checked={voice === id} onPress={() => setVoice(id)} style={[s.choice, i > 0 && s.divider]}>
                <View style={[s.radio, voice === id && s.radioOn]}>{voice === id ? <View style={s.dot} /> : null}</View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.choiceTitle}>{title}</Text>
                  <Text style={s.choiceAbout}>{about}</Text>
                </View>
              </Pressable>
            ))}
          </View>
          {voice === "sarvam" && provider !== "sarvam" ? (
            <Field
              label={current?.keys.sarvam ? `Sarvam key (saved, ending ${current.keys.sarvam.replace("…", "")})` : "Sarvam key"}
              value={voiceKey}
              onChangeText={setVoiceKey}
              secureTextEntry
              placeholder={current?.keys.sarvam ? "Leave empty to keep the saved key" : "Paste your Sarvam key here"}
            />
          ) : null}
        </View>

        </>
        ) : null}

        <View style={{ gap: 16 }}>
          <ErrorText>{error}</ErrorText>
          {saved ? <Text style={s.saved}>Saved ✓ Buddy will use this from the next message.</Text> : null}
          <Button title="Save" onPress={save} busy={busy} />
        </View>
      </ScrollView>
    </Page>
  );
}

/** A drop-down: shows the choice picked, tap to see the others. */
function Dropdown<T extends string>({ label, options, value, onChange }: {
  label: string; options: { id: T; title: string; about: string; badge?: string }[]; value: T; onChange: (id: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const picked = options.find((o) => o.id === value) ?? options[0];
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={s.card}>
        <Pressable accessibilityRole="button" aria-expanded={open} aria-label={`${label}: ${picked.title}`} onPress={() => setOpen(!open)} style={s.choice}>
          <View style={{ flex: 1, gap: 2 }}>
            <TitleWithBadge title={picked.title} badge={picked.badge} />
            <Text style={s.choiceAbout}>{picked.about}</Text>
          </View>
          <Text style={s.chevron}>{open ? "⌃" : "⌄"}</Text>
        </Pressable>
        {open
          ? options.filter((o) => o.id !== picked.id).map((o) => (
              <Pressable key={o.id} accessibilityRole="menuitem" onPress={() => { onChange(o.id); setOpen(false); }} style={[s.choice, s.divider]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <TitleWithBadge title={o.title} badge={o.badge} />
                  <Text style={s.choiceAbout}>{o.about}</Text>
                </View>
              </Pressable>
            ))
          : null}
      </View>
    </View>
  );
}

/** A choice's title, with a small green tag beside it (like "Key saved") when there is one. */
function TitleWithBadge({ title, badge }: { title: string; badge?: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <Text style={s.choiceTitle}>{title}</Text>
      {badge ? <Text style={s.badge}>{badge}</Text> : null}
    </View>
  );
}

const ANOTHER = "\u0000another";

/** A drop-down of the service's models, plus "Another model" to type any name. Empty value means the first (default). */
function ModelPicker({ models, value, onChange, hint }: {
  models: ModelChoice[]; value: string; onChange: (id: string) => void; hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const known = !value ? models[0] : models.find((m) => m.id === value);
  const [typing, setTyping] = useState(!known);
  const another: ModelChoice = { id: ANOTHER, title: "Another model", about: "Type the name of any other model." };
  const picked = typing ? another : known!;
  const options = [...models, another];
  const titleOf = (m: ModelChoice) => m.title + (m.id === models[0].id ? " (default)" : "");
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>Model</Text>
      <View style={s.card}>
        <Pressable accessibilityRole="button" aria-expanded={open} aria-label={`Model: ${picked.title}`} onPress={() => setOpen(!open)} style={s.choice}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.choiceTitle}>{titleOf(picked)}</Text>
            <Text style={s.choiceAbout}>{picked.about}</Text>
          </View>
          <Text style={s.chevron}>{open ? "⌃" : "⌄"}</Text>
        </Pressable>
        {open
          ? options.filter((m) => m.id !== picked.id).map((m) => (
              <Pressable key={m.id} accessibilityRole="menuitem" onPress={() => {
                setOpen(false);
                if (m.id === ANOTHER) { setTyping(true); onChange(""); }
                else { setTyping(false); onChange(m.id === models[0].id ? "" : m.id); }
              }} style={[s.choice, s.divider]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.choiceTitle}>{titleOf(m)}</Text>
                  <Text style={s.choiceAbout}>{m.about}</Text>
                </View>
              </Pressable>
            ))
          : null}
      </View>
      {typing ? (
        <>
          <Field label="Model name" value={value} onChangeText={onChange} placeholder={models[0].id} />
          {hint ? <Text style={styles.rowMeta}>{hint}</Text> : null}
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  chevron: { fontFamily: font.semibold, fontSize: 20, color: colors.soft },
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16 },
  choice: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 14 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.red },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.red },
  choiceTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  choiceAbout: { fontFamily: font.regular, fontSize: 14, lineHeight: 19, color: colors.soft },
  saved: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  segments: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  segment: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper },
  segmentOn: { borderColor: colors.red, backgroundColor: colors.red },
  segmentText: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  segmentTextOn: { color: colors.paper },
  badge: { fontFamily: font.semibold, fontSize: 12, color: "#1E6B3A", backgroundColor: "#E3F3E8", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
  moreRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6 },
  moreText: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
});
