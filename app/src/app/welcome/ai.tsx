// First-run setup, step 1: pick an AI service and paste its key, with steps for getting one.
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, ApiError, type AiChoice } from "@/lib/api";
import { AI_SERVICES, type AiService, type Provider } from "@/lib/aiServices";
import { SetupSteps } from "@/lib/SetupSteps";
import { colors, font } from "@/lib/theme";
import { Button, Field, Page, Problem, styles } from "@/lib/ui";

const SERVICES = AI_SERVICES.filter((a) => a.id !== "local");

/**
 * Why a key wasn't saved, the same three ways for every service. The server tries the key with
 * the service before saving it and says which went wrong.
 */
type Trouble = { kind: "wrong_key" | "no_credit" | "no_connection" | "other"; hint?: string };

function troubleFrom(problem: unknown): Trouble {
  if (problem instanceof ApiError) {
    const kind = problem.body?.problem;
    if (problem.status === 0 || kind === "unreachable") return { kind: "no_connection" };
    if (kind === "wrong_key" || kind === "no_credit") return { kind };
  }
  return { kind: "other", hint: (problem as Error).message };
}

export default function SetupAi() {
  const [current, setCurrent] = useState<AiChoice | null>(null);
  const [provider, setProvider] = useState<Provider>("claude");
  const [key, setKey] = useState("");
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api.ai().then((ai) => {
      setCurrent(ai);
      if (ai.provider && ai.provider !== "local") setProvider(ai.provider);
      if (ai.provider && ai.provider !== "local" && ai.keys[ai.provider]) setDone(true);
    }, () => {});
  }, []);

  const service = SERVICES.find((a) => a.id === provider)!;

  async function save() {
    setTrouble(null);
    const pasted = key.trim();
    if (!pasted) return setTrouble({ kind: "wrong_key", hint: `Paste your ${service.keyName} first.` });
    // A key for another service, or half a key: caught before asking the service.
    const closest = SERVICES.filter((a) => a.keyStart && pasted.startsWith(a.keyStart))
      .sort((x, y) => (y.keyStart?.length ?? 0) - (x.keyStart?.length ?? 0))[0];
    if (closest && closest.id !== provider) return setTrouble({ kind: "wrong_key", hint: `That looks like ${/^[AEIOU]/.test(closest.name) ? "an" : "a"} ${closest.name} key. Pick ${closest.name} above.` });
    if (service.keyStart && !pasted.startsWith(service.keyStart)) return setTrouble({ kind: "wrong_key" });
    setBusy(true);
    try {
      // Only the service and key change here; the other AI settings stay as they were.
      setCurrent(await api.saveAi(provider, "", key.trim(), current?.fileProvider ?? "same", "", current?.voice ?? "browser", "", current?.effort ?? ""));
      setKey("");
      setDone(true);
    } catch (problem) {
      setTrouble(troubleFrom(problem));
    } finally {
      setBusy(false);
    }
  }

  const notReady = current !== null && !current.ready;

  if (done) {
    const using = SERVICES.find((a) => a.id === (current?.provider ?? provider));
    return (
      <Page>
        <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 24 }}>
          <SetupSteps step={1} />
          <View style={s.tick}><Text style={s.tickText}>✓</Text></View>
          <View style={{ gap: 8 }}>
            <Text style={styles.title}>Buddy is connected</Text>
            <Text style={styles.body}>
              Buddy will use {using?.title ?? "your AI service"}. You can change the service or model any time in Me → AI model.
            </Text>
          </View>
          <View style={{ gap: 4 }}>
            <Button title="Next: your family" onPress={() => router.push("/welcome/family")} />
            <Button title="Use a different key" kind="quiet" onPress={() => setDone(false)} />
          </View>
        </ScrollView>
      </Page>
    );
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 22 }} keyboardShouldPersistTaps="handled">
        <SetupSteps step={1} />
        <View style={{ gap: 8 }}>
          <Text style={styles.title}>Connect an AI service</Text>
          <Text style={styles.body}>
            Buddy uses an AI service to understand and answer you. You pay the service directly, usually a few dollars a month for a family. Your key is kept locked on your family's server.
          </Text>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={styles.label}>Pick a service</Text>
          <View style={s.card} accessibilityRole="radiogroup">
            {SERVICES.map((a, i) => (
              <Pressable key={a.id} accessibilityRole="radio" aria-checked={provider === a.id} onPress={() => { setProvider(a.id); setKey(""); setTrouble(null); }} style={[s.choice, i > 0 && s.divider]}>
                <View style={[s.radio, provider === a.id && s.radioOn]}>{provider === a.id ? <View style={s.dot} /> : null}</View>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Text style={s.choiceTitle}>{a.title}</Text>
                    {i === 0 ? <Text style={s.badge}>Recommended</Text> : null}
                  </View>
                  <Text style={s.choiceAbout}>{a.setupNote}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={s.howTo}>
          <Text style={styles.label}>Getting your {service.keyName}</Text>
          {service.keySteps?.map((step, i) => (
            <View key={step} style={{ flexDirection: "row", gap: 10 }}>
              <Text style={s.howNumber}>{i + 1}.</Text>
              <Text style={[styles.rowMeta, { flex: 1, lineHeight: 20 }]}>{step}</Text>
            </View>
          ))}
          <Button title={`Open ${service.keyFrom}`} kind="outline" onPress={() => service.keyUrl && Linking.openURL(service.keyUrl)} />
        </View>

        <View style={{ gap: 16 }}>
          <Field label={service.keyName ?? "Key"} value={key} onChangeText={setKey} secureTextEntry placeholder={`Paste your ${service.keyName} here`} onSubmitEditing={save} />
          {notReady ? <Problem title="Keys can't be saved yet">Ask whoever set up your server to add its DATA_KEY setting.</Problem> : null}
          {trouble && !notReady ? <TroubleBox trouble={trouble} service={service} retry={save} /> : null}
          {notReady ? null : <Button title={busy ? "Checking your key…" : "Check and save"} onPress={save} busy={busy} />}
          <Button title="Skip for now" kind="quiet" onPress={() => router.push("/welcome/family")} />
        </View>
      </ScrollView>
    </Page>
  );
}

/** What went wrong with the key: a short title with the service's name, one line, one button. */
function TroubleBox({ trouble, service, retry }: { trouble: Trouble; service: AiService; retry: () => void }) {
  const name = service.name;
  const open = (url?: string) => () => url && Linking.openURL(url);
  switch (trouble.kind) {
    case "wrong_key":
      return (
        <Problem title={`${name} didn't accept this key`} action={{ title: "Get a new key", onPress: open(service.keyUrl) }}>
          {trouble.hint ?? "Check you copied all of it, or make a new one."}
        </Problem>
      );
    case "no_credit":
      return (
        <Problem title={`No credit on your ${name} account`} action={{ title: "Add credit", onPress: open(service.billingUrl ?? service.keyUrl) }}>
          Add a little credit, then try again.
        </Problem>
      );
    case "no_connection":
      return (
        <Problem title={`Couldn't connect to ${name}`} action={{ title: "Try again", onPress: retry }}>
          Check your internet and try again.
        </Problem>
      );
    default:
      return <Problem title="Something went wrong" action={{ title: "Try again", onPress: retry }}>{trouble.hint ?? "Please try again."}</Problem>;
  }
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16 },
  choice: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 13 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.red },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.red },
  choiceTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  choiceAbout: { fontFamily: font.regular, fontSize: 14, lineHeight: 19, color: colors.soft },
  badge: { fontFamily: font.semibold, fontSize: 12, color: "#1E6B3A", backgroundColor: "#E3F3E8", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
  howTo: { backgroundColor: colors.fill, borderRadius: 16, padding: 16, gap: 10 },
  howNumber: { fontFamily: font.semibold, fontSize: 14, color: colors.ink, width: 18 },
  tick: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.done, alignItems: "center", justifyContent: "center", marginTop: 12 },
  tickText: { fontFamily: font.bold, fontSize: 36, color: colors.paper },
});
