// A child's school week (design: F-Timetable): Timetable tab with the day's periods, and a
// School events tab with that child's events from the calendar. The timetable is uploaded
// (Buddy reads it, you check it, then save) or typed in period by period.
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type CalEvent, type Period, type Week } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { addDays, dayHeading, fromIso, iso, niceTime, today } from "@/lib/dates";
import { useFamily } from "@/lib/family";
import { formWith, pickPdfOrPhoto } from "@/lib/pickFile";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat"] as const;
type Day = (typeof DAYS)[number];
const EMPTY: Week = { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] };

// Block colours from the design: subjects blue, food orange, everything else grey.
const BLOCK = {
  subject: { bg: "#E6EEF8", bar: "#2F6DB5" },
  food: { bg: "#FBE9D6", bar: "#C2701E" },
  other: { bg: "#EFEBE2", bar: "#8C887E" },
};

// School event tags from the design, worked out from the event's title.
function tagFor(title: string) {
  const t = title.toLowerCase();
  if (/holiday|vacation|break|closed|diwali|christmas|winter|summer/.test(t)) return { label: "Holiday", bg: "#E3F1E8", fg: "#1E6B3C" };
  if (/exam|test|assessment|quiz/.test(t)) return { label: "Exam", bg: "#FBE3DF", fg: "#8E2618" };
  if (/due|submit|project|homework|assignment/.test(t)) return { label: "Due", bg: "#FFF4D6", fg: "#6A4B00" };
  if (/meeting|ptm|parent|teacher/.test(t)) return { label: "Meeting", bg: "#EFE3F5", fg: "#6B3790" };
  return { label: "Event", bg: "#E6EEF8", fg: "#1F4E87" };
}

/** This week's Monday to Saturday, as dates. */
function thisWeek(): Record<Day, string> {
  const t = fromIso(today());
  const monday = addDays(today(), -((t.getDay() + 6) % 7));
  return Object.fromEntries(DAYS.map((d, i) => [d, addDays(monday, i)])) as Record<Day, string>;
}

export default function Timetable() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const kids = members.filter((m) => m.kind === "kid");
  const kid = kids.find((k) => k.name === name);
  const dates = useMemo(thisWeek, []);
  const todayKey = (DAYS.find((d) => dates[d] === today()) ?? "mon") as Day;
  const [day, setDay] = useState<Day>(todayKey);
  const [tab, setTab] = useState<"day" | "events">("day");
  const [week, setWeek] = useState<Week | null>(null);
  const [draft, setDraft] = useState<Week | null>(null); // a week read from a file, being checked
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [newPeriod, setNewPeriod] = useState<Period>({ start: "", end: "", name: "", detail: "", kind: "subject" });

  const load = useCallback(async () => {
    if (!name) return;
    try {
      const [w, ev] = await Promise.all([api.timetable(name), api.calendar(today(), addDays(today(), 180))]);
      setWeek(w);
      setEvents(ev.filter((e) => e.who.some((x) => x.toLowerCase() === name.toLowerCase()) && e.repeat !== "weekly"));
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [name]);

  useEffect(() => {
    setDraft(null);
    load();
  }, [load]);

  async function upload() {
    setError("");
    const file = await pickPdfOrPhoto();
    if (!file) return;
    setBusy("read");
    try {
      const { week: found } = await api.readTimetableFile(formWith(file));
      if (!Object.values(found).some((p) => p.length)) setError("Buddy couldn't find any periods in that file. Try a clearer photo.");
      else setDraft(found);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function save(w: Week) {
    setBusy("save");
    setError("");
    try {
      setWeek((await api.saveTimetable(name, w)).week);
      setDraft(null);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function addPeriod() {
    if (!week) return;
    if (!/^\d\d:\d\d$/.test(newPeriod.start) || !newPeriod.name.trim()) {
      return setError("A period needs a start time like 08:10 and a name.");
    }
    setAdding(false);
    save({ ...week, [day]: [...week[day], newPeriod] });
    setNewPeriod({ start: "", end: "", name: "", detail: "", kind: "subject" });
  }

  const shown = draft ?? week ?? EMPTY;
  const periods = shown[day];
  const nextKid = kids.length > 1 ? kids[(kids.findIndex((k) => k.name === name) + 1) % kids.length] : null;

  if (!kid && members.length) {
    return (
      <Page>
        <View style={{ paddingTop: 20, gap: 16 }}>
          <BackLink label="Calendar" fallback="/calendar" />
          <Text style={styles.body}>There's no child called {name}. Add children in Me → Family.</Text>
        </View>
      </Page>
    );
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackLink label="Calendar" fallback="/calendar" />
        <View style={s.head}>
          <View style={[s.avatar, { backgroundColor: kid?.colour ?? colors.red }]}>
            <Text style={s.avatarText}>{name?.charAt(0).toUpperCase()}</Text>
          </View>
          <Text style={styles.title}>{name}</Text>
          {kid?.className ? <Text style={s.className}>Class {kid.className}</Text> : null}
          {nextKid ? (
            <Pressable accessibilityRole="button" onPress={() => router.setParams({ name: nextKid.name })} style={s.switch}>
              <View style={[s.dot, { backgroundColor: nextKid.colour }]} />
              <Text style={s.switchText}>{nextKid.name}</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={s.tabs} accessibilityRole="tablist">
          {(["day", "events"] as const).map((t) => (
            <Pressable key={t} accessibilityRole="tab" aria-selected={tab === t} onPress={() => setTab(t)} style={[s.tab, tab === t && s.tabOn]}>
              <Text style={[s.tabText, tab === t && s.tabTextOn]}>{t === "day" ? "Timetable" : "School events"}</Text>
            </Pressable>
          ))}
        </View>
        <ErrorText>{error}</ErrorText>

        {tab === "day" ? (
          <>
            <View style={s.strip}>
              {DAYS.map((d) => {
                const on = d === day;
                const isToday = dates[d] === today();
                return (
                  <Pressable key={d} accessibilityRole="button" aria-pressed={on} onPress={() => setDay(d)} style={s.stripDay}>
                    <Text style={s.stripName}>{d.toUpperCase()}</Text>
                    <View style={[s.stripNum, on && s.stripNumOn]}>
                      <Text style={[s.stripNumText, on && { color: colors.paper }, isToday && !on && { textDecorationLine: "underline" }]}>
                        {fromIso(dates[d]).getDate()}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {draft ? (
              <View style={s.draftNote}>
                <Text style={styles.rowText}>Buddy read this from your file. Check every day, then save.</Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}><Button title="Save timetable" busy={busy === "save"} onPress={() => save(draft)} /></View>
                  <View style={{ flex: 1 }}><Button title="Cancel" kind="outline" onPress={() => setDraft(null)} /></View>
                </View>
              </View>
            ) : null}

            <SectionHeading>{dayHeading(dates[day])}</SectionHeading>
            {week === null && !error ? <ActivityIndicator color={colors.red} /> : null}
            {week && !periods.length ? (
              <Text style={styles.body}>
                {Object.values(shown).some((p) => p.length) ? "No periods saved for this day." : `No timetable for ${name} yet. Upload a photo or PDF of it, or add periods one by one.`}
              </Text>
            ) : null}
            <View style={{ gap: 6 }}>
              {periods.map((p, i) => (
                <View key={i} style={s.periodRow}>
                  <Text style={s.periodTime}>{p.start}</Text>
                  <View style={[s.block, { backgroundColor: BLOCK[p.kind].bg, borderLeftColor: BLOCK[p.kind].bar }]}>
                    <Text style={s.periodName}>{p.name}</Text>
                    {p.detail || p.end ? <Text style={s.periodDetail}>{[p.end ? `${p.start} – ${p.end}` : "", p.detail].filter(Boolean).join(" · ")}</Text> : null}
                  </View>
                  {!draft ? (
                    <Pressable accessibilityRole="button" aria-label={`Remove ${p.name}`} hitSlop={8} onPress={() => week && save({ ...week, [day]: week[day].filter((_, j) => j !== i) })}>
                      <Ionicons name="close" size={18} color={colors.faint} />
                    </Pressable>
                  ) : null}
                </View>
              ))}
            </View>

            {!draft && week ? (
              adding ? (
                <View style={s.addForm}>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TextInput value={newPeriod.start} onChangeText={(v) => setNewPeriod({ ...newPeriod, start: v })} placeholder="08:10" style={[s.input, { width: 80 }]} aria-label="Starts" />
                    <TextInput value={newPeriod.end} onChangeText={(v) => setNewPeriod({ ...newPeriod, end: v })} placeholder="08:50" style={[s.input, { width: 80 }]} aria-label="Ends" />
                    <TextInput value={newPeriod.name} onChangeText={(v) => setNewPeriod({ ...newPeriod, name: v })} placeholder="P1 · Maths" style={[s.input, { flex: 1 }]} aria-label="Period" />
                  </View>
                  <TextInput value={newPeriod.detail} onChangeText={(v) => setNewPeriod({ ...newPeriod, detail: v })} placeholder="Teacher, or what to bring (optional)" style={s.input} aria-label="Detail" />
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {(["subject", "food", "other"] as const).map((k) => (
                      <Pressable key={k} accessibilityRole="button" aria-pressed={newPeriod.kind === k} onPress={() => setNewPeriod({ ...newPeriod, kind: k })} style={[s.kindChip, { backgroundColor: newPeriod.kind === k ? BLOCK[k].bar : BLOCK[k].bg }]}>
                        <Text style={[s.kindText, newPeriod.kind === k && { color: colors.paper }]}>{k === "subject" ? "Subject" : k === "food" ? "Meal" : "Other"}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <View style={{ flex: 1 }}><Button title={`Add to ${day.toUpperCase()}`} busy={busy === "save"} onPress={addPeriod} /></View>
                    <View style={{ flex: 1 }}><Button title="Cancel" kind="outline" onPress={() => setAdding(false)} /></View>
                  </View>
                </View>
              ) : (
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}><Button title="+ Add a period" kind="outline" onPress={() => setAdding(true)} /></View>
                  <View style={{ flex: 1 }}><Button title={busy === "read" ? "Reading…" : "Upload timetable"} kind="outline" busy={busy === "read"} onPress={upload} /></View>
                </View>
              )
            ) : null}
            {busy === "read" ? <Text style={styles.rowMeta}>Buddy is reading the timetable. On the small local model this can take a minute or two.</Text> : null}
          </>
        ) : (
          <>
            <Text style={styles.body}>
              Everything for {name} from the family calendar: events, holidays, exams, meetings and due dates. Upload the school calendar on the Calendar tab and Buddy adds them.
            </Text>
            {events.length === 0 ? <Text style={styles.rowMeta}>Nothing coming up for {name}.</Text> : null}
            {events.map((e) => {
              const tag = tagFor(e.title);
              const d = fromIso(e.date);
              return (
                <Pressable key={e.id + e.date} accessibilityRole="button" onPress={() => router.push({ pathname: "/calendar/event", params: { id: e.id } })} style={[styles.row, { alignItems: "center" }]}>
                  <View style={s.dateBox}>
                    <Text style={s.dateMon}>{d.toLocaleDateString(undefined, { month: "short" }).toUpperCase()}</Text>
                    <Text style={s.dateDay}>{d.getDate()}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.periodName}>{e.title}</Text>
                    <Text style={styles.rowMeta}>{[niceTime(e.time), e.end_date ? `until ${dayHeading(e.end_date)}` : "", e.place, e.note].filter(Boolean).join(" · ") || dayHeading(e.date)}</Text>
                  </View>
                  <Text style={[s.tag, { backgroundColor: tag.bg, color: tag.fg }]}>{tag.label}</Text>
                </Pressable>
              );
            })}
          </>
        )}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  avatar: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: font.bold, fontSize: 17, color: colors.paper },
  className: { fontFamily: font.medium, fontSize: 15, color: colors.soft },
  switch: {
    marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 6, height: 40, paddingHorizontal: 12,
    borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper,
  },
  switchText: { fontFamily: font.bold, fontSize: 14, color: colors.ink },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tabs: { flexDirection: "row", backgroundColor: colors.fill, borderRadius: 10, padding: 3 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center" },
  tabOn: { backgroundColor: colors.paper },
  tabText: { fontFamily: font.medium, fontSize: 14, color: "#4E4A43" },
  tabTextOn: { fontFamily: font.semibold, color: colors.ink },
  strip: { flexDirection: "row", justifyContent: "space-between" },
  stripDay: { alignItems: "center", gap: 4, flex: 1 },
  stripName: { fontFamily: font.semibold, fontSize: 12, color: colors.soft },
  stripNum: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  stripNumOn: { backgroundColor: colors.ink },
  stripNumText: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  draftNote: { gap: 10, padding: 14, backgroundColor: "#FFF4D6", borderRadius: 12 },
  periodRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  periodTime: { width: 44, fontFamily: font.medium, fontSize: 13, color: colors.soft },
  block: { flex: 1, borderLeftWidth: 3, borderRadius: 6, paddingVertical: 6, paddingHorizontal: 10, gap: 1 },
  periodName: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  periodDetail: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  addForm: { gap: 10, padding: 12, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 12 },
  input: {
    fontFamily: font.regular, fontSize: 15, color: colors.ink, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8,
  },
  kindChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  kindText: { fontFamily: font.semibold, fontSize: 13, color: colors.ink },
  dateBox: { width: 48, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, alignItems: "center" },
  dateMon: { fontFamily: font.bold, fontSize: 11, color: colors.redText },
  dateDay: { fontFamily: font.heavy, fontSize: 20, color: colors.ink },
  tag: { fontFamily: font.bold, fontSize: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, overflow: "hidden" },
});
