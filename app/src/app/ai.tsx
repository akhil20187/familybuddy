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

// Claude models to pick from. The first is the default (what Buddy uses when none is picked).
const CLAUDE_MODELS = [
  { id: "claude-haiku-5-5", title: "Haiku 5.5", about: "Fastest and cheapest. Good for everyday family chat." },
  { id: "claude-sonnet-5-5", title: "Sonnet 5.5", about: "Smarter, a little slower and costs more." },
  { id: "claude-opus-5-5", title: "Opus 5.5", about: "Smartest. Slowest and costs the most." },
];

// keyFrom: where to get a key, shown under the key box.
const CHOICES: { id: Provider; title: string; about: string; modelHint: string; keyFrom?: string }[] = [
  { id: "claude", title: "Claude (Anthropic)", about: "Fast and smart. Messages go to Anthropic to be answered.", modelHint: "claude-haiku-5-5", keyFrom: "console.anthropic.com" },
  { id: "openai", title: "ChatGPT models (OpenAI)", about: "Messages go to OpenAI to be answered.", modelHint: "gpt-5.4-mini", keyFrom: "platform.openai.com/api-keys" },
  { id: "google", title: "Gemini (Google)", about: "Messages go to Google to be answered.", modelHint: "gemini-3.8-flash", keyFrom: "aistudio.google.com/apikey" },
  { id: "openrouter", title: "OpenRouter", about: "One key for hundreds of models. Messages go to OpenRouter.", modelHint: "anthropic/claude-haiku-5.5", keyFrom: "openrouter.ai/keys" },
  { id: "sarvam", title: "Sarvam", about: "Made in India, good with Indian languages. Messages go to Sarvam.", modelHint: "sarvam-m", keyFrom: "dashboard.sarvam.ai" },
  { id: "local", title: "Local model", about: "Runs on your own computer, so messages stay home. Slower.", modelHint: "qwen3.5:4b" },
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
          options={CHOICES}
          value={provider}
          onChange={(id) => {
            setProvider(id);
            setModel(id === current?.provider ? current.model : "");
            setKey("");
          }}
        />

        <View style={{ gap: 16 }}>
          {provider !== "local" ? (
            <Field
              label={savedKey ? `Key (saved, ending ${savedKey.replace("…", "")}). Paste a new one to replace it` : "Key"}
              value={key}
              onChangeText={setKey}
              secureTextEntry
              placeholder={savedKey ? "Leave empty to keep the saved key" : "Paste the key here"}
            />
          ) : null}
          {choice.keyFrom && !savedKey ? <Text style={styles.rowMeta}>Get a key at {choice.keyFrom}</Text> : null}
          {provider === "claude" ? (
            <ModelPicker value={model} onChange={setModel} />
          ) : (
            <View style={{ gap: 6 }}>
              <Field label="Model name (optional)" value={model} onChangeText={setModel} placeholder={choice.modelHint} />
              <Text style={styles.rowMeta}>
                {provider === "openrouter"
                  ? `Leave empty for ${choice.modelHint}. Any model listed at openrouter.ai/models works; pick one that can use tools.`
                  : `Leave empty for ${choice.modelHint}.`}
              </Text>
            </View>
          )}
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
  label: string; options: { id: T; title: string; about: string }[]; value: T; onChange: (id: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const picked = options.find((o) => o.id === value) ?? options[0];
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={s.card}>
        <Pressable accessibilityRole="button" aria-expanded={open} aria-label={`${label}: ${picked.title}`} onPress={() => setOpen(!open)} style={s.choice}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.choiceTitle}>{picked.title}</Text>
            <Text style={s.choiceAbout}>{picked.about}</Text>
          </View>
          <Text style={s.chevron}>{open ? "⌃" : "⌄"}</Text>
        </Pressable>
        {open
          ? options.filter((o) => o.id !== picked.id).map((o) => (
              <Pressable key={o.id} accessibilityRole="menuitem" onPress={() => { onChange(o.id); setOpen(false); }} style={[s.choice, s.divider]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.choiceTitle}>{o.title}</Text>
                  <Text style={s.choiceAbout}>{o.about}</Text>
                </View>
              </Pressable>
            ))
          : null}
      </View>
    </View>
  );
}

/** A drop-down of Claude models: shows the one picked, tap to see the others. */
function ModelPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const known = CLAUDE_MODELS.find((m) => m.id === value);
  const picked = known ?? (value ? { id: value, title: value, about: "Set earlier by name." } : CLAUDE_MODELS[0]);
  const options = known || !value ? CLAUDE_MODELS : [...CLAUDE_MODELS, picked];
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>Model</Text>
      <View style={s.card}>
        <Pressable accessibilityRole="button" aria-expanded={open} aria-label={`Model: ${picked.title}`} onPress={() => setOpen(!open)} style={s.choice}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.choiceTitle}>{picked.title}{picked.id === CLAUDE_MODELS[0].id ? " (default)" : ""}</Text>
            <Text style={s.choiceAbout}>{picked.about}</Text>
          </View>
          <Text style={s.chevron}>{open ? "⌃" : "⌄"}</Text>
        </Pressable>
        {open
          ? options.filter((m) => m.id !== picked.id).map((m) => (
              <Pressable key={m.id} accessibilityRole="menuitem" onPress={() => { onChange(m.id); setOpen(false); }} style={[s.choice, s.divider]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.choiceTitle}>{m.title}{m.id === CLAUDE_MODELS[0].id ? " (default)" : ""}</Text>
                  <Text style={s.choiceAbout}>{m.about}</Text>
                </View>
              </Pressable>
            ))
          : null}
      </View>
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
  moreRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6 },
  moreText: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
});
