// Upload a school calendar PDF or photo. Buddy reads it and shows what it found; you check
// the list (untick or fix anything), then add the rest to the calendar. Nothing is saved before that.
// Design: F-Caught ("Buddy found this… Check it, then add").
import Ionicons from "@expo/vector-icons/Ionicons";
import * as DocumentPicker from "expo-document-picker";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type FoundEvent } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { dayHeading, niceTime } from "@/lib/dates";
import { useFamily } from "@/lib/family";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

type Picked = { name: string; mimeType: string; file?: File; uri: string };
type Row = FoundEvent & { keep: boolean; editing?: boolean };

export default function Upload() {
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const [file, setFile] = useState<Picked | null>(null);
  const [who, setWho] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);

  async function choose() {
    setError("");
    const result = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "image/jpeg", "image/png", "image/webp"], copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.length) return;
    const a = result.assets[0];
    setFile({ name: a.name, mimeType: a.mimeType ?? "", file: (a as { file?: File }).file, uri: a.uri });
    setRows(null);
  }

  async function read() {
    if (!file) return;
    setReading(true);
    setError("");
    try {
      const form = new FormData();
      if (Platform.OS === "web" && file.file) form.append("file", file.file, file.name);
      else form.append("file", { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
      form.append("who", JSON.stringify(who));
      const { events } = await api.readCalendarFile(form);
      setRows(events.map((e) => ({ ...e, keep: true })));
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setReading(false);
    }
  }

  async function add() {
    const chosen = (rows ?? []).filter((r) => r.keep).map(({ keep: _k, editing: _e, ...e }) => e);
    if (!chosen.length) return setError("Tick at least one thing to add.");
    setAdding(true);
    try {
      await api.addEvents(chosen);
      router.replace("/calendar");
    } catch (problem) {
      setError((problem as Error).message);
      setAdding(false);
    }
  }

  const change = (i: number, patch: Partial<Row>) => setRows((all) => all?.map((r, j) => (j === i ? { ...r, ...patch } : r)) ?? null);
  const kept = (rows ?? []).filter((r) => r.keep).length;

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackLink label="Calendar" fallback="/calendar" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Upload a calendar</Text>
          <Text style={styles.body}>
            A school calendar, holiday list or event notice, as a PDF or a photo. Buddy reads it and shows you what it found. Nothing is added until you say so.
          </Text>
        </View>

        <Pressable accessibilityRole="button" onPress={choose} style={s.pick}>
          <Ionicons name={file ? "document-text-outline" : "cloud-upload-outline"} size={22} color={colors.ink} />
          <Text style={[styles.rowText, { flex: 1 }]} numberOfLines={1}>{file ? file.name : "Choose a PDF or photo"}</Text>
          <Text style={styles.link}>{file ? "Change" : "Choose"}</Text>
        </Pressable>

        <View style={{ gap: 6 }}>
          <Text style={styles.label}>Who is it for?</Text>
          <View style={s.chips}>
            <Pressable accessibilityRole="button" aria-pressed={!who.length} onPress={() => setWho([])} style={[s.chip, !who.length && s.chipOn]}>
              <Text style={[s.chipText, !who.length && { color: colors.paper }]}>Whole family</Text>
            </Pressable>
            {members.map((m) => {
              const on = who.includes(m.name);
              return (
                <Pressable key={m.name} accessibilityRole="button" aria-pressed={on} onPress={() => setWho(on ? who.filter((w) => w !== m.name) : [...who, m.name])} style={[s.chip, on && s.chipOn]}>
                  <View style={[s.dot, { backgroundColor: m.colour }]} />
                  <Text style={[s.chipText, on && { color: colors.paper }]}>{m.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <ErrorText>{error}</ErrorText>
        {rows === null ? (
          <Button title={reading ? "Buddy is reading… this can take a minute" : "Read it"} onPress={read} busy={reading} />
        ) : null}
        {reading ? <Text style={styles.rowMeta}>On the small local model this can take a minute or two.</Text> : null}

        {rows && rows.length === 0 ? (
          <Text style={styles.body}>Buddy couldn't find any dated events in that file. Try a clearer photo, or a PDF if the school sent one.</Text>
        ) : null}

        {rows && rows.length > 0 ? (
          <View style={{ gap: 4 }}>
            <SectionHeading>Buddy found {rows.length} · untick anything wrong, tap a row to fix it</SectionHeading>
            {rows.map((r, i) => (
              <View key={i} style={[styles.row, { alignItems: "flex-start" }]}>
                <Pressable
                  accessibilityRole="checkbox"
                  aria-checked={r.keep}
                  aria-label={`Add ${r.title}`}
                  onPress={() => change(i, { keep: !r.keep })}
                  style={[s.tick, r.keep && s.tickOn]}
                  hitSlop={10}
                >
                  {r.keep ? <Ionicons name="checkmark" size={14} color={colors.paper} /> : null}
                </Pressable>
                {r.editing ? (
                  <View style={{ flex: 1, gap: 6 }}>
                    <TextInput value={r.title} onChangeText={(v) => change(i, { title: v })} style={s.edit} aria-label="What" />
                    <TextInput value={r.date} onChangeText={(v) => change(i, { date: v })} style={s.edit} aria-label="Date (YYYY-MM-DD)" />
                    <TextInput value={r.time ?? ""} onChangeText={(v) => change(i, { time: v })} style={s.edit} placeholder="Time, like 08:00 (optional)" aria-label="Time" />
                    <Pressable onPress={() => change(i, { editing: false })}>
                      <Text style={styles.link}>Done</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable accessibilityRole="button" aria-label={`Fix ${r.title}`} onPress={() => change(i, { editing: true })} style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.rowText, !r.keep && { color: colors.faint, textDecorationLine: "line-through" }]}>{r.title}</Text>
                    <Text style={styles.rowMeta}>
                      {[
                        /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? dayHeading(r.date) : r.date,
                        r.end_date ? `until ${dayHeading(r.end_date)}` : "",
                        niceTime(r.time),
                        r.place,
                        r.note,
                        r.link ? `link: ${r.link}` : "",
                      ].filter(Boolean).join(" · ")}
                    </Text>
                  </Pressable>
                )}
              </View>
            ))}
            <View style={{ paddingTop: 12, gap: 10 }}>
              <Button title={`Add ${kept} to the calendar`} onPress={add} busy={adding} />
              <Button title="Read a different file" kind="outline" onPress={() => { setRows(null); setFile(null); }} />
            </View>
          </View>
        ) : null}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  pick: {
    flexDirection: "row", alignItems: "center", gap: 12, padding: 14, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderStyle: "dashed", borderRadius: 12,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 36,
    borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tick: { width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: colors.faint, alignItems: "center", justifyContent: "center", marginTop: 2 },
  tickOn: { backgroundColor: colors.red, borderColor: colors.red },
  edit: {
    fontFamily: font.regular, fontSize: 15, color: colors.ink, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6,
  },
});
