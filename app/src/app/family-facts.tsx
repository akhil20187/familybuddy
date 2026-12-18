// About the family: what Buddy remembers about each person (health, food, likes and dislikes, other).
// Any grown-up can add, change or delete a fact; Buddy uses exactly what is here on its next message.
// Kids can't open this (the server refuses a kid's iPad session).
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, FACT_KINDS, type Fact, type FactKind } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Field, Page, styles } from "@/lib/ui";

const EVERYONE = "Whole family";
type Draft = { id?: string; person: string; kind: FactKind; text: string };

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" aria-checked={on} aria-label={label} onPress={onPress} style={[s.chip, on && s.chipOn]}>
      <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export default function FamilyFacts() {
  const [facts, setFacts] = useState<Fact[] | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sheetError, setSheetError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = useCallback(async () => {
    try {
      const [got, grownUps, people] = await Promise.all([
        api.facts(),
        api.family().catch(() => []),
        api.people().catch(() => []),
      ]);
      setFacts(got.facts);
      setNames([...grownUps.map((p) => p.name), ...people.map((p) => p.name)]);
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Everyone who can have facts: the family, anyone already named on a fact, and the whole family last.
  const choices = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const name of [...names, ...(facts ?? []).map((f) => f.person)]) {
      const key = name.trim().toLowerCase();
      if (!key || key === EVERYONE.toLowerCase() || seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
    return [...out, EVERYONE];
  }, [names, facts]);

  // One card per person who has facts, in the family's order, whole family last.
  const cards = useMemo(() => {
    const order = (person: string) => {
      const at = choices.findIndex((c) => c.toLowerCase() === person.toLowerCase());
      return at === -1 ? choices.length : at;
    };
    const groups = new Map<string, Fact[]>();
    for (const f of facts ?? []) groups.set(f.person, [...(groups.get(f.person) ?? []), f]);
    return [...groups.entries()].sort((a, b) => order(a[0]) - order(b[0]));
  }, [facts, choices]);

  function open(next: Draft) {
    setSheetError("");
    setConfirmRemove(false);
    setDraft(next);
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    setSheetError("");
    try {
      const fact = { person: draft.person, kind: draft.kind, text: draft.text };
      if (draft.id) await api.editFact(draft.id, fact);
      else await api.addFact(fact);
      setDraft(null);
      load();
    } catch (problem) {
      setSheetError((problem as Error).message);
      load();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!draft?.id) return;
    setBusy(true);
    try {
      await api.removeFact(draft.id);
      setDraft(null);
      load();
    } catch (problem) {
      setSheetError((problem as Error).message);
      load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
        <BackLink label="Me" fallback="/me" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>About the family</Text>
          <Text style={styles.body}>
            Buddy adds to this as it learns from chats. Your changes are what Buddy uses. Only grown-ups can see this page.
          </Text>
        </View>

        <ErrorText>{error}</ErrorText>
        {facts === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {facts && !facts.length ? <Text style={styles.body}>Nothing yet. Add a fact, or tell Buddy in Chat.</Text> : null}

        {cards.map(([person, list]) => (
          <View key={person} style={s.card}>
            <Text style={s.person}>{person}</Text>
            {(Object.keys(FACT_KINDS) as FactKind[]).map((kind) => {
              const these = list.filter((f) => f.kind === kind);
              if (!these.length) return null;
              return (
                <View key={kind} style={{ gap: 2 }}>
                  <Text style={s.kind}>{FACT_KINDS[kind]}</Text>
                  {these.map((f) => (
                    <Pressable
                      key={f.id}
                      accessibilityRole="button"
                      aria-label={`Change: ${f.text}`}
                      onPress={() => open({ id: f.id, person: f.person, kind: f.kind, text: f.text })}
                      style={s.fact}
                    >
                      <Text style={s.factText}>{f.text}</Text>
                      {f.by === "buddy" ? <Text style={s.fromBuddy}>Buddy</Text> : null}
                    </Pressable>
                  ))}
                </View>
              );
            })}
          </View>
        ))}

        <Button title="+ Add a fact" onPress={() => open({ person: choices[0] ?? EVERYONE, kind: "health", text: "" })} />
      </ScrollView>

      <Modal visible={Boolean(draft)} transparent animationType="slide" onRequestClose={() => setDraft(null)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setDraft(null)} style={s.scrim} />
        {draft ? (
          <ScrollView style={s.sheet} contentContainerStyle={{ gap: 12, padding: 20, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
            <Text style={s.sheetTitle}>{draft.id ? "Change fact" : "Add a fact"}</Text>
            <Text style={styles.rowMeta}>Who is it about?</Text>
            <View style={s.chips}>
              {choices.map((name) => (
                <Chip key={name} label={name} on={name.toLowerCase() === draft.person.toLowerCase()} onPress={() => setDraft({ ...draft, person: name })} />
              ))}
            </View>
            <Text style={styles.rowMeta}>What kind?</Text>
            <View style={s.chips}>
              {(Object.keys(FACT_KINDS) as FactKind[]).map((kind) => (
                <Chip key={kind} label={FACT_KINDS[kind]} on={draft.kind === kind} onPress={() => setDraft({ ...draft, kind })} />
              ))}
            </View>
            <Field
              label="The fact"
              value={draft.text}
              onChangeText={(v) => setDraft({ ...draft, text: v })}
              placeholder="Allergic to peanuts"
              maxLength={200}
              multiline
            />
            <ErrorText>{sheetError}</ErrorText>
            <Button title={draft.id ? "Save changes" : "Save fact"} onPress={save} busy={busy} />
            {draft.id ? (
              confirmRemove ? (
                <View style={{ gap: 8 }}>
                  <Text style={styles.rowText}>Delete this fact? Buddy will stop using it straight away.</Text>
                  <Button title="Yes, delete it" kind="outline" onPress={remove} busy={busy} />
                  <Button title="Keep it" kind="quiet" onPress={() => setConfirmRemove(false)} />
                </View>
              ) : (
                <Button title="Delete fact" kind="quiet" onPress={() => setConfirmRemove(true)} />
              )
            ) : null}
          </ScrollView>
        ) : null}
      </Modal>
    </Page>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 16, gap: 10 },
  person: { fontFamily: font.display, fontSize: 18, color: colors.ink },
  kind: { fontFamily: font.semibold, fontSize: 12, letterSpacing: 0.6, textTransform: "uppercase", color: colors.meta },
  fact: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  factText: { flex: 1, fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: colors.ink },
  fromBuddy: { fontFamily: font.medium, fontSize: 12, color: colors.soft, backgroundColor: colors.fill, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, overflow: "hidden" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: colors.paper },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: font.medium, fontSize: 14, color: colors.ink },
  chipTextOn: { color: colors.paper },
  scrim: { flex: 1, backgroundColor: "rgba(26,26,26,0.35)" },
  sheet: { maxHeight: "85%", backgroundColor: colors.cream, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetTitle: { fontFamily: font.display, fontSize: 22, color: colors.ink },
});
