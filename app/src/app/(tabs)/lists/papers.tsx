// Family papers (design: F-Papers): passports, insurance, car papers and the like, kept on the
// family's own server for the grown-ups. Search, filter by person, see what expires soon, open,
// add (+) and change or remove (tap a paper).
import Ionicons from "@expo/vector-icons/Ionicons";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type Paper } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { DateField } from "@/lib/DateField";
import { addDays, dayHeading, today } from "@/lib/dates";
import { useFamily } from "@/lib/family";
import { formWith, pickPdfOrPhoto, type PickedFile } from "@/lib/pickFile";
import { openFile } from "@/lib/openFile";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Field, Page, SectionHeading, styles } from "@/lib/ui";

const HOME = "Home and car";
const SOON_DAYS = 90;

type Draft = { id?: number; title: string; person: string; expires: string; file: PickedFile | null };

export default function Papers() {
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const [papers, setPapers] = useState<Paper[] | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sheetError, setSheetError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = useCallback(async () => {
    try {
      setPapers(await api.papers());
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

  const all = papers ?? [];
  const whose = (p: Paper) => p.person || HOME;
  const people = [...new Set(all.map(whose))].sort((a, b) => (a === HOME ? 1 : b === HOME ? -1 : a.localeCompare(b)));
  const words = search.trim().toLowerCase();
  const shown = all.filter(
    (p) => (filter === "All" || whose(p) === filter) && (!words || `${p.title} ${p.person} ${p.filename}`.toLowerCase().includes(words)),
  );
  const soon = all
    .filter((p) => p.expires && p.expires <= addDays(today(), SOON_DAYS))
    .sort((a, b) => (a.expires ?? "").localeCompare(b.expires ?? ""));
  const colourOf = (name: string) => members.find((m) => m.name.toLowerCase() === name.toLowerCase())?.colour ?? colors.ink;

  async function save() {
    if (!draft) return;
    setSheetError("");
    if (!draft.title.trim()) return setSheetError("Give the paper a name, like \"Aarav's passport\".");
    setBusy(true);
    try {
      if (draft.id) {
        await api.changePaper(draft.id, { title: draft.title, person: draft.person, expires: draft.expires || null });
      } else {
        if (!draft.file) return setSheetError("Choose the file first.");
        await api.addPaper(formWith(draft.file, { title: draft.title, person: draft.person, expires: draft.expires }));
      }
      setDraft(null);
      load();
    } catch (problem) {
      setSheetError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!draft?.id) return;
    setBusy(true);
    try {
      await api.removePaper(draft.id);
      setDraft(null);
      setConfirmRemove(false);
      load();
    } catch (problem) {
      setSheetError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function choose() {
    const file = await pickPdfOrPhoto();
    if (file && draft) setDraft({ ...draft, file, title: draft.title || file.name.replace(/\.[a-z0-9]+$/i, "") });
  }

  const open = (p: Paper) => openFile(`/api/papers/${p.id}/file`, p.filename || p.title, p.kind);

  const row = (p: Paper) => {
    const expired = p.expires && p.expires < today();
    return (
      <View key={p.id} style={styles.row}>
        <Pressable
          accessibilityRole="button"
          aria-label={`Change ${p.title}`}
          onPress={() => { setSheetError(""); setConfirmRemove(false); setDraft({ id: p.id, title: p.title, person: p.person, expires: p.expires ?? "", file: null }); }}
          style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 12 }}
        >
          <View style={[s.initial, { backgroundColor: p.person ? colourOf(p.person) : colors.fill }]}>
            {p.person ? <Text style={s.initialText}>{p.person.charAt(0).toUpperCase()}</Text> : <Ionicons name="home-outline" size={16} color={colors.ink} />}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.title}>{p.title}</Text>
            <Text style={[styles.rowMeta, expired && { color: colors.redDark }]}>
              {[p.kind === "pdf" ? "PDF" : "Photo", p.expires ? `${expired ? "expired" : "expires"} ${dayHeading(p.expires)}` : ""].filter(Boolean).join(" · ")}
            </Text>
          </View>
        </Pressable>
        <Pressable accessibilityRole="link" aria-label={`Open ${p.title}`} onPress={() => open(p)} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
          <Text style={s.open}>Open</Text>
          <Ionicons name="arrow-up-outline" size={14} color={colors.redText} style={{ transform: [{ rotate: "45deg" }] }} />
        </Pressable>
      </View>
    );
  };

  const groups = [
    { title: "People", rows: shown.filter((p) => p.person) },
    { title: HOME, rows: shown.filter((p) => !p.person) },
  ];

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackLink label="Lists" fallback="/lists" />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={styles.title}>Family papers</Text>
          <Pressable
            accessibilityRole="button"
            aria-label="Add a paper"
            onPress={() => { setSheetError(""); setDraft({ title: "", person: "", expires: "", file: null }); }}
            style={s.plus}
          >
            <Ionicons name="add" size={26} color={colors.paper} />
          </Pressable>
        </View>
        <Text style={styles.rowMeta}>Grown-ups only · kept safe on your family's own server</Text>

        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Find a paper, e.g. Aarav's passport"
          placeholderTextColor={colors.faint}
          style={s.search}
          aria-label="Find a paper"
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {["All", ...people].map((p) => {
            const on = filter === p;
            return (
              <Pressable key={p} accessibilityRole="button" aria-pressed={on} onPress={() => setFilter(p)} style={[s.chip, on && s.chipOn]}>
                <Text style={[s.chipText, on && { color: colors.paper }]}>{p === "All" ? `All · ${all.length}` : p}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {soon.length ? (
          <Pressable accessibilityRole="link" onPress={() => open(soon[0])} style={s.soon}>
            <Text style={s.soonLabel}>{soon[0].expires! < today() ? "EXPIRED" : "EXPIRING SOON"}</Text>
            <Text style={s.soonTitle}>{soon[0].title} · {soon[0].expires! < today() ? "expired" : "expires"} {dayHeading(soon[0].expires!)}</Text>
            {soon.length > 1 ? <Text style={s.soonMore}>and {soon.length - 1} more within {SOON_DAYS / 30} months</Text> : null}
          </Pressable>
        ) : null}

        <ErrorText>{error}</ErrorText>
        {papers === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {papers && !all.length ? (
          <Text style={styles.body}>No papers yet. Tap + to add a passport, insurance or car papers as a PDF or photo.</Text>
        ) : null}
        {papers && all.length && !shown.length ? <Text style={styles.body}>Nothing matches that.</Text> : null}

        {groups.map((g) =>
          g.rows.length ? (
            <View key={g.title} style={{ gap: 2 }}>
              <SectionHeading>{g.title}</SectionHeading>
              {g.rows.map(row)}
            </View>
          ) : null,
        )}
      </ScrollView>

      <Modal visible={Boolean(draft)} transparent animationType="slide" onRequestClose={() => setDraft(null)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setDraft(null)} style={s.scrim} />
        {draft ? (
          <ScrollView style={s.sheet} contentContainerStyle={{ gap: 14, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
            <Text style={s.sheetTitle}>{draft.id ? "Change paper" : "Add a paper"}</Text>
            {!draft.id ? (
              <Pressable accessibilityRole="button" onPress={choose} style={s.pick}>
                <Ionicons name={draft.file ? "document-text-outline" : "cloud-upload-outline"} size={22} color={colors.ink} />
                <Text style={[styles.rowText, { flex: 1 }]} numberOfLines={1}>{draft.file ? draft.file.name : "Choose a PDF or photo"}</Text>
                <Text style={styles.link}>{draft.file ? "Change" : "Choose"}</Text>
              </Pressable>
            ) : null}
            <Field label="Name" value={draft.title} onChangeText={(v) => setDraft({ ...draft, title: v })} autoCapitalize="sentences" placeholder="Aarav's passport" />
            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Whose is it?</Text>
              <View style={s.chips}>
                {[...members.map((m) => m.name), ""].map((name) => {
                  const on = draft.person === name;
                  return (
                    <Pressable key={name || HOME} accessibilityRole="button" aria-pressed={on} onPress={() => setDraft({ ...draft, person: name })} style={[s.chip, on && s.chipOn]}>
                      <Text style={[s.chipText, on && { color: colors.paper }]}>{name || HOME}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <View style={{ flexDirection: "row" }}>
              <DateField label="Expires (optional)" value={draft.expires} onChange={(v) => setDraft({ ...draft, expires: v })} />
            </View>
            <ErrorText>{sheetError}</ErrorText>
            <Button title={draft.id ? "Save changes" : "Save paper"} onPress={save} busy={busy} />
            {draft.id ? (
              confirmRemove ? (
                <View style={{ gap: 8 }}>
                  <Text style={styles.rowText}>Remove {draft.title} from Family papers? The file is deleted and can't be brought back.</Text>
                  <Button title="Yes, remove it" kind="outline" onPress={remove} busy={busy} />
                  <Button title="Keep it" kind="quiet" onPress={() => setConfirmRemove(false)} />
                </View>
              ) : (
                <Button title="Remove paper" kind="quiet" onPress={() => setConfirmRemove(true)} />
              )
            ) : null}
          </ScrollView>
        ) : null}
      </Modal>
    </Page>
  );
}

const s = StyleSheet.create({
  plus: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
  search: { fontFamily: font.regular, fontSize: 16, color: colors.ink, backgroundColor: colors.fill, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, justifyContent: "center" },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  soon: { backgroundColor: "#FFF4D6", borderRadius: 14, padding: 14, gap: 3 },
  soonLabel: { fontFamily: font.bold, fontSize: 12, letterSpacing: 0.5, color: "#6A4B00" },
  soonTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  soonMore: { fontFamily: font.regular, fontSize: 13, color: "#6A4B00" },
  initial: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  initialText: { fontFamily: font.bold, fontSize: 14, color: colors.paper },
  title: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  open: { fontFamily: font.semibold, fontSize: 15, color: colors.redText },
  scrim: { flex: 1, backgroundColor: "rgba(26,26,26,0.35)" },
  sheet: { maxHeight: "85%", backgroundColor: colors.cream, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  sheetTitle: { fontFamily: font.display, fontSize: 22, color: colors.ink },
  pick: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, backgroundColor: colors.paper, borderWidth: 1, borderColor: "#C9C3B6", borderStyle: "dashed", borderRadius: 12 },
});
