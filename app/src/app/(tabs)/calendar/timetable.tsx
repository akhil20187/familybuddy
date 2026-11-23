// A child's page (G-Child, from F-Timetable): Timetable and School events tabs.
// - The week strip moves between weeks ("‹ 16 – 22 Nov · This week · 30 Nov – 6 Dec ›").
// - "Updated today, 8:12 pm · from Tatva 4A.pdf · Replace" says where the timetable came from.
// - Tap a period to change it (G-EditPeriod): times, teacher, what to bring, kind, or delete.
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type CalEvent, type Period, type TimetableInfo } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { TimeField } from "@/lib/DateField";
import { addDays, dayHeading, fromIso, niceTime, today, updatedLabel, weekdayKey, weekStart } from "@/lib/dates";
import { useFamily } from "@/lib/family";
import { BLOCK, PeriodBlocks } from "@/lib/PeriodBlocks";
import { holidayOn, periodsOn } from "@/lib/school";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, styles } from "@/lib/ui";
import { WeekStrip } from "@/lib/WeekStrip";

const TAG_STYLE: Record<string, { bg: string; fg: string }> = {
  Event: { bg: "#E6EEF8", fg: "#1F4E87" },
  Holiday: { bg: "#E3F1E8", fg: "#1E6B3C" },
  Exam: { bg: "#FBE3DF", fg: "#8E2618" },
  Due: { bg: "#FFF4D6", fg: "#6A4B00" },
  Meeting: { bg: "#EFE3F5", fg: "#6B3790" },
};

type Editing = { day: Exclude<ReturnType<typeof weekdayKey>, "sun">; index: number; period: Period };

export default function Timetable() {
  const params = useLocalSearchParams<{ name: string; date?: string; from?: string }>();
  const name = params.name;
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const kids = members.filter((m) => m.kind === "kid");
  const kid = kids.find((k) => k.name === name);
  const [date, setDate] = useState(params.date || today());
  const [monday, setMonday] = useState(weekStart(params.date || today()));
  const [tab, setTab] = useState<"day" | "events">("day");
  const [info, setInfo] = useState<TimetableInfo | null>(null);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!name) return;
    try {
      const [tt, ev] = await Promise.all([api.timetable(name), api.calendar(addDays(today(), -30), addDays(today(), 330))]);
      setInfo(tt);
      setEvents(ev.filter((e) => e.school && (!e.who.length || e.who.some((x) => x.toLowerCase() === name.toLowerCase()))));
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [name]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveWeek(week: TimetableInfo["week"]) {
    setBusy(true);
    try {
      await api.saveTimetable(name, week, info?.source ?? "");
      setEditing(null);
      await load();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function saveEdit(remove = false) {
    if (!info || !editing) return;
    const day = [...info.week[editing.day]];
    if (remove) day.splice(editing.index, 1);
    else day[editing.index] = editing.period;
    saveWeek({ ...info.week, [editing.day]: day });
  }

  const holiday = holidayOn(events, name, date);
  const periods = holiday ? [] : periodsOn(info ?? undefined, date);
  const hasAny = info ? Object.values(info.week).some((p) => p.length) : false;
  const nextKid = kids.length > 1 ? kids[(kids.findIndex((k) => k.name === name) + 1) % kids.length] : null;
  const upcoming = events.filter((e) => (e.end_date || e.date) >= today());

  if (!kid && members.length) {
    return (
      <Page>
        <View style={{ paddingTop: 20, gap: 16 }}>
          {params.from === "me" ? <BackLink label="Me" fallback="/calendar" to="/me" /> : <BackLink label="Calendar" fallback="/calendar" />}
          <Text style={styles.body}>There's no child called {name}. Add children in Me → Family.</Text>
        </View>
      </Page>
    );
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 14 }}>
        {params.from === "me" ? <BackLink label="Me" fallback="/calendar" to="/me" /> : <BackLink label="Calendar" fallback="/calendar" />}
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
        {info === null && !error ? <ActivityIndicator color={colors.red} /> : null}

        {tab === "day" && info ? (
          <>
            <WeekStrip
              monday={monday}
              selected={date}
              onSelect={setDate}
              onWeek={setMonday}
              dots={new Set(upcoming.map((e) => e.date))}
              quiet={(d) => weekdayKey(d) === "sun" || !periodsOn(info, d).length}
            />
            {hasAny ? (
              <View style={s.status}>
                <Text style={s.tick}>✓</Text>
                <Text style={s.statusText}>
                  {[updatedLabel(info.updated) || "Saved earlier", info.source ? `from ${info.source}` : ""].filter(Boolean).join(" · ")}
                </Text>
                <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/calendar/upload", params: { kind: "timetable", name } })}>
                  <Text style={styles.link}>Replace</Text>
                </Pressable>
              </View>
            ) : null}

            <Text style={s.dayHead}>
              {fromIso(date).toLocaleDateString(undefined, { weekday: "long" })}
              {date === today() ? " · Today" : date === addDays(today(), 1) ? " · Tomorrow" : ` · ${fromIso(date).getDate()} ${fromIso(date).toLocaleDateString(undefined, { month: "short" })}`}
              {periods.length ? " · tap a period to change it" : ""}
            </Text>

            {holiday ? <Text style={styles.body}>No school: {holiday.title}.</Text> : null}
            {!holiday && !periods.length && hasAny ? (
              <Text style={styles.body}>{weekdayKey(date) === "sun" ? "Sunday — no school." : "No school periods saved for this day."}</Text>
            ) : null}
            {!hasAny ? (
              <View style={{ gap: 12 }}>
                <Text style={styles.body}>No timetable for {name} yet. Upload a photo or PDF of it and Buddy reads it for you to check.</Text>
                <Button title="Upload timetable" onPress={() => router.push({ pathname: "/calendar/upload", params: { kind: "timetable", name } })} />
              </View>
            ) : null}
            <PeriodBlocks
              periods={periods}
              onPress={(i) => {
                const day = weekdayKey(date);
                if (day !== "sun") setEditing({ day, index: i, period: { ...periods[i] } });
              }}
            />
          </>
        ) : null}

        {tab === "events" ? (
          <>
            <Text style={styles.body}>Everything from {name}'s school: events, holidays, exams, meetings and due dates.</Text>
            {upcoming.length === 0 ? <Text style={styles.rowMeta}>Nothing coming up yet.</Text> : null}
            {upcoming.map((e) => {
              const tag = TAG_STYLE[e.tag || "Event"] ?? TAG_STYLE.Event;
              const d = fromIso(e.date);
              return (
                <Pressable key={e.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/calendar/event", params: { id: e.id } })} style={[styles.row, { alignItems: "center" }]}>
                  <View style={s.dateBox}>
                    <Text style={s.dateMon}>{d.toLocaleDateString(undefined, { month: "short" }).toUpperCase()}</Text>
                    <Text style={s.dateDay}>{d.getDate()}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.eventTitle}>{e.title}</Text>
                    <Text style={styles.rowMeta}>{[niceTime(e.time), e.end_date ? `until ${dayHeading(e.end_date)}` : "", e.place, e.note].filter(Boolean).join(" · ") || dayHeading(e.date)}</Text>
                  </View>
                  <Text style={[s.tag, { backgroundColor: tag.bg, color: tag.fg }]}>{e.tag || "Event"}</Text>
                </Pressable>
              );
            })}
            <Button title="Upload the school calendar" kind="outline" onPress={() => router.push({ pathname: "/calendar/upload", params: { kind: "calendar", name } })} />
          </>
        ) : null}
      </ScrollView>

      <Modal visible={Boolean(editing)} transparent animationType="slide" onRequestClose={() => setEditing(null)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setEditing(null)} style={s.scrim} />
        {editing ? (
          <View style={s.sheet}>
            <View style={s.grabber} />
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
              <Text style={s.sheetTitle}>Change period</Text>
              <Text style={styles.rowMeta}>{fromIso(date).toLocaleDateString(undefined, { weekday: "long" })}</Text>
            </View>
            <Text style={styles.label}>Subject</Text>
            <TextInput value={editing.period.name} onChangeText={(v) => setEditing({ ...editing, period: { ...editing.period, name: v } })} style={s.input} aria-label="Subject" />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TimeField label="Starts" value={editing.period.start} onChange={(v) => setEditing({ ...editing, period: { ...editing.period, start: v } })} />
              <TimeField label="Ends" value={editing.period.end} onChange={(v) => setEditing({ ...editing, period: { ...editing.period, end: v } })} />
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.label}>Teacher</Text>
                <TextInput value={editing.period.detail} onChangeText={(v) => setEditing({ ...editing, period: { ...editing.period, detail: v } })} style={s.input} aria-label="Teacher" />
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.label}>Bring</Text>
                <TextInput value={editing.period.bring ?? ""} onChangeText={(v) => setEditing({ ...editing, period: { ...editing.period, bring: v } })} placeholder="PE kit" placeholderTextColor={colors.faint} style={s.input} aria-label="Bring" />
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {(["subject", "food", "other"] as const).map((k) => (
                <Pressable key={k} accessibilityRole="button" aria-pressed={editing.period.kind === k} onPress={() => setEditing({ ...editing, period: { ...editing.period, kind: k } })} style={[s.kindChip, { backgroundColor: editing.period.kind === k ? BLOCK[k].bar : BLOCK[k].bg }]}>
                  <Text style={[s.kindText, editing.period.kind === k && { color: colors.paper }]}>{k === "subject" ? "Subject" : k === "food" ? "Meal" : "Other"}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: "row", gap: 10, paddingTop: 4 }}>
              <View style={{ flex: 1 }}><Button title="Save" busy={busy} onPress={() => saveEdit(false)} /></View>
              <View style={{ flex: 1 }}><Button title="Delete period" kind="outline" onPress={() => saveEdit(true)} /></View>
            </View>
          </View>
        ) : null}
      </Modal>
    </Page>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  avatar: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: font.bold, fontSize: 16, color: colors.paper },
  className: { fontFamily: font.medium, fontSize: 15, color: colors.meta },
  switch: {
    marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 6, height: 40, paddingHorizontal: 12,
    borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper,
  },
  switchText: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tabs: { flexDirection: "row", backgroundColor: "#EFEBE2", borderRadius: 10, padding: 3 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center" },
  tabOn: { backgroundColor: colors.paper },
  tabText: { fontFamily: font.medium, fontSize: 14, color: "#4E4A43" },
  tabTextOn: { fontFamily: font.semibold, color: colors.ink },
  status: { flexDirection: "row", alignItems: "center", gap: 8 },
  tick: { fontFamily: font.bold, fontSize: 14, color: "#1E6B3C" },
  statusText: { flex: 1, fontFamily: font.regular, fontSize: 13, color: colors.meta },
  dayHead: { fontFamily: font.medium, fontSize: 14, color: colors.meta },
  eventTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  dateBox: { width: 48, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, alignItems: "center" },
  dateMon: { fontFamily: font.bold, fontSize: 11, color: colors.soft },
  dateDay: { fontFamily: font.heavy, fontSize: 20, color: colors.ink },
  tag: { fontFamily: font.bold, fontSize: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, overflow: "hidden" },
  scrim: { flex: 1, backgroundColor: "rgba(26,26,26,0.35)" },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 34, gap: 12 },
  grabber: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line },
  sheetTitle: { fontFamily: font.heavy, fontSize: 22, color: colors.ink },
  input: {
    fontFamily: font.regular, fontSize: 16, color: colors.ink, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11,
  },
  kindChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8 },
  kindText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
});
