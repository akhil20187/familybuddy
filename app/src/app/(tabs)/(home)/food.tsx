// Food in school (design: F-Food): the week's breakfast and lunch, the same for all the kids.
// Grown-ups upload the school's menu (Buddy reads it, you check it, then save), or tap a day to
// fix it. What the kids said (Yum / Not for me) shows under each day.
import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type FoodDay } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { addDays, fromIso, today, updatedLabel, weekStart } from "@/lib/dates";
import { SCHOOL_DAYS, useFoodWeek, weekRange } from "@/lib/food";
import { formWith, pickPdfOrPhoto } from "@/lib/pickFile";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, styles } from "@/lib/ui";

const EMPTY: FoodDay = { breakfast: "", snack: "", lunch: "", note: "" };
const MEALS: { key: keyof FoodDay; label: string }[] = [
  { key: "breakfast", label: "Breakfast" },
  { key: "snack", label: "Snack" },
  { key: "lunch", label: "Lunch" },
];

export default function Food() {
  const [monday, setMonday] = useState(weekStart(today()));
  const { week, error, reload } = useFoodWeek(monday);
  const [editing, setEditing] = useState<{ date: string; day: FoodDay } | null>(null);
  // Uploading: which week, then what Buddy found, ready to check and save.
  const [upload, setUpload] = useState<{ week: string; found: Record<string, FoodDay> | null; file: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const days = Array.from({ length: SCHOOL_DAYS }, (_, i) => addDays(monday, i));
  const thisMonday = weekStart(today());

  async function saveDay() {
    if (!editing) return;
    setBusy(true);
    setProblem("");
    try {
      await api.saveFood({ [editing.date]: editing.day }, week?.source ?? "");
      setEditing(null);
      reload();
    } catch (p) {
      setProblem((p as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function readMenu() {
    if (!upload) return;
    const file = await pickPdfOrPhoto();
    if (!file) return;
    setBusy(true);
    setProblem("");
    try {
      const { days: found } = await api.readMenu(formWith(file, { week: upload.week }));
      if (!Object.keys(found).length) setProblem("Buddy couldn't find a menu in that file. Try a clearer photo.");
      setUpload({ ...upload, found, file: file.name });
    } catch (p) {
      setProblem((p as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveUpload() {
    if (!upload?.found) return;
    setBusy(true);
    setProblem("");
    try {
      await api.saveFood(upload.found, upload.file);
      const first = Object.keys(upload.found).sort()[0];
      setUpload(null);
      if (first) setMonday(weekStart(first));
      reload();
    } catch (p) {
      setProblem((p as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
        <BackLink label="Today" fallback="/" />
        <Text style={styles.title}>Food in school</Text>

        <View style={s.weekBar}>
          <Pressable accessibilityRole="button" aria-label="Previous week" onPress={() => setMonday(addDays(monday, -7))} style={s.arrow}>
            <Text style={s.arrowText}>‹</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setMonday(thisMonday)} style={{ flex: 1, alignItems: "center" }}>
            <Text style={s.weekText}>
              {monday === thisMonday ? "This week" : monday === addDays(thisMonday, 7) ? "Next week" : monday === addDays(thisMonday, -7) ? "Last week" : "Week"} · {weekRange(monday)}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" aria-label="Next week" onPress={() => setMonday(addDays(monday, 7))} style={s.arrow}>
            <Text style={s.arrowText}>›</Text>
          </Pressable>
        </View>

        {week?.source ? (
          <Text style={styles.rowMeta}>From {week.source}{week.updated ? ` · ${updatedLabel(week.updated).toLowerCase()}` : ""} · the same for all the kids</Text>
        ) : null}
        <ErrorText>{error}</ErrorText>

        <View>
          {days.map((d) => {
            const day = week?.days[d];
            const votes = Object.entries(week?.votes[d] ?? {});
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                aria-label={`Change food on ${fromIso(d).toDateString()}`}
                onPress={() => setEditing({ date: d, day: { ...EMPTY, ...day } })}
                style={s.day}
              >
                <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                  <Text style={s.dayName}>{fromIso(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}</Text>
                  {d === today() ? <Text style={s.tag}>Today</Text> : null}
                  {day?.note ? <Text style={[s.tag, { marginLeft: "auto" }]}>{day.note}</Text> : null}
                </View>
                {day ? (
                  MEALS.filter((m) => day[m.key]).map((m) => (
                    <View key={m.key} style={s.meal}>
                      <Text style={s.mealLabel}>{m.label}</Text>
                      <Text style={s.mealText}>{day[m.key]}</Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.rowMeta}>Nothing on the menu · tap to add</Text>
                )}
                {votes.length ? (
                  <View style={s.votes}>
                    {votes.map(([kid, v]) => (
                      <Text key={kid} style={[s.vote, v === "yum" ? s.yum : s.no]}>{kid}: {v === "yum" ? "Yum 😋" : "Not for me"}</Text>
                    ))}
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <Button title="Upload the school's menu" kind="outline" onPress={() => { setProblem(""); setUpload({ week: monday, found: null, file: "" }); }} />
        <Text style={[styles.rowMeta, { textAlign: "center" }]}>Or tap a day to type it in. Kids see this on their iPad.</Text>
      </ScrollView>

      {/* Change one day */}
      <Modal visible={Boolean(editing)} transparent animationType="slide" onRequestClose={() => setEditing(null)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setEditing(null)} style={s.scrim} />
        {editing ? (
          <View style={s.sheet}>
            <Text style={s.sheetTitle}>{fromIso(editing.date).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}</Text>
            {[...MEALS, { key: "note" as const, label: "Note (optional)" }].map((m) => (
              <View key={m.key} style={{ gap: 4 }}>
                <Text style={styles.label}>{m.label}</Text>
                <TextInput
                  value={editing.day[m.key]}
                  onChangeText={(v) => setEditing({ ...editing, day: { ...editing.day, [m.key]: v } })}
                  style={s.input}
                  placeholder={m.key === "note" ? "Special lunch" : ""}
                  placeholderTextColor={colors.faint}
                  aria-label={m.label}
                />
              </View>
            ))}
            <ErrorText>{problem}</ErrorText>
            <Button title="Save" onPress={saveDay} busy={busy} />
            <Button title="Clear this day" kind="quiet" onPress={() => setEditing({ ...editing, day: { ...EMPTY } })} />
          </View>
        ) : null}
      </Modal>

      {/* Upload the menu: which week → read → check → save */}
      <Modal visible={Boolean(upload)} transparent animationType="slide" onRequestClose={() => setUpload(null)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setUpload(null)} style={s.scrim} />
        {upload ? (
          <ScrollView style={s.sheetScroll} contentContainerStyle={{ gap: 12, padding: 20, paddingBottom: 32 }}>
            <Text style={s.sheetTitle}>{upload.found ? "Check the menu" : "Upload the school's menu"}</Text>
            {!upload.found ? (
              <>
                <Text style={styles.label}>Which week is it for?</Text>
                <Text style={styles.rowMeta}>If the menu shows dates, Buddy uses those instead.</Text>
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                  {[thisMonday, addDays(thisMonday, 7)].map((w) => (
                    <Pressable key={w} accessibilityRole="button" aria-pressed={upload.week === w} onPress={() => setUpload({ ...upload, week: w })} style={[s.chip, upload.week === w && s.chipOn]}>
                      <Text style={[s.chipText, upload.week === w && { color: colors.paper }]}>{w === thisMonday ? "This week" : "Next week"} · {weekRange(w)}</Text>
                    </Pressable>
                  ))}
                </View>
                <ErrorText>{problem}</ErrorText>
                <Pressable accessibilityRole="button" onPress={readMenu} style={s.pick}>
                  <Ionicons name="cloud-upload-outline" size={22} color={colors.ink} />
                  <Text style={[styles.rowText, { flex: 1 }]}>{busy ? "Buddy is reading…" : "Choose a photo or PDF of the menu"}</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.rowMeta}>Buddy read {upload.file}. Saving replaces these days' food.</Text>
                {Object.entries(upload.found).map(([d, day]) => (
                  <View key={d} style={s.day}>
                    <Text style={s.dayName}>{fromIso(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</Text>
                    {MEALS.filter((m) => day[m.key]).map((m) => (
                      <View key={m.key} style={s.meal}>
                        <Text style={s.mealLabel}>{m.label}</Text>
                        <Text style={s.mealText}>{day[m.key]}</Text>
                      </View>
                    ))}
                  </View>
                ))}
                <ErrorText>{problem}</ErrorText>
                <Button title={`Save ${Object.keys(upload.found).length} days`} onPress={saveUpload} busy={busy} />
                <Button title="Cancel" kind="quiet" onPress={() => setUpload(null)} />
              </>
            )}
          </ScrollView>
        ) : null}
      </Modal>
    </Page>
  );
}

const s = StyleSheet.create({
  weekBar: { flexDirection: "row", alignItems: "center", gap: 10 },
  arrow: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  arrowText: { fontFamily: font.semibold, fontSize: 22, color: colors.ink },
  weekText: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  day: { gap: 4, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  dayName: { fontFamily: font.bold, fontSize: 16, color: colors.ink },
  tag: { fontFamily: font.semibold, fontSize: 12, color: colors.redText },
  meal: { flexDirection: "row", gap: 12 },
  mealLabel: { width: 76, fontFamily: font.regular, fontSize: 14, color: colors.meta },
  mealText: { flex: 1, fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  votes: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 4 },
  vote: { fontFamily: font.semibold, fontSize: 12, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, overflow: "hidden" },
  yum: { backgroundColor: "#E3F1E8", color: "#1E6B3C" },
  no: { backgroundColor: colors.fill, color: colors.meta },
  scrim: { flex: 1, backgroundColor: "rgba(26,26,26,0.35)" },
  sheet: { backgroundColor: colors.cream, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32, gap: 12 },
  sheetScroll: { maxHeight: "85%", backgroundColor: colors.cream, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetTitle: { fontFamily: font.display, fontSize: 22, color: colors.ink },
  input: { fontFamily: font.regular, fontSize: 16, color: colors.ink, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, justifyContent: "center" },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  pick: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, backgroundColor: colors.paper, borderWidth: 1, borderColor: "#C9C3B6", borderStyle: "dashed", borderRadius: 12 },
});
