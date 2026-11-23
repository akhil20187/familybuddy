// One Upload screen for both kinds of file (G-Upload → G-Check → G-Saved).
// 1. What is it? School calendar or Timetable; whose; the file; Read it.
// 2. Check what Buddy found: events to tick, or the timetable's days (tap a day to see it).
// 3. Saved: a green message saying exactly what changed, and what to do next.
// Opened with ?kind=timetable&name=Aarav (from a child's page) it starts with those picked.
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type FoundEvent, type TimetableInfo } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { dayHeading, niceTime, today } from "@/lib/dates";
import { useFamily } from "@/lib/family";
import { BLOCK } from "@/lib/PeriodBlocks";
import { formWith, pickPdfOrPhoto, type PickedFile } from "@/lib/pickFile";
import { schoolSummary } from "@/lib/school";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

type Kind = "calendar" | "timetable";
type Row = FoundEvent & { keep: boolean; editing?: boolean };
const DAY_NAMES: Record<string, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat" };

const isIsoDate = (d?: string): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
/** Over before today (weekly events never are). */
const isPast = (e: FoundEvent) => e.repeat !== "weekly" && isIsoDate(e.date) && (e.end_date || e.date) < today();

export default function Upload() {
  const params = useLocalSearchParams<{ kind?: Kind; name?: string }>();
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const kids = members.filter((m) => m.kind === "kid");
  const [kind, setKind] = useState<Kind>(params.kind ?? "calendar");
  const [who, setWho] = useState<string[]>(params.name ? [params.name] : []);
  const [child, setChild] = useState<string>(params.name ?? "");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [reading, setReading] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [week, setWeek] = useState<TimetableInfo["week"] | null>(null);
  const [current, setCurrent] = useState<TimetableInfo | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ title: string; text: string } | null>(null);
  const [error, setError] = useState("");

  const timetableChild = child || kids[0]?.name || "";

  async function choose() {
    setError("");
    const picked = await pickPdfOrPhoto();
    if (picked) setFile(picked);
  }

  async function read() {
    if (!file) return setError("Choose the file first.");
    if (kind === "timetable" && !timetableChild) return setError("Add your child in Me → Family first, then upload their timetable.");
    setReading(true);
    setError("");
    try {
      if (kind === "calendar") {
        const { events } = await api.readCalendarFile(formWith(file, { who: JSON.stringify(who) }));
        if (!events.length) setError("Buddy couldn't find any dated events in that file. Try a clearer photo, or a PDF if the school sent one.");
        // Dates that have already passed start unticked (often last year's calendar).
        setRows(events.map((e) => ({ ...e, keep: !isPast(e) })));
      } else {
        const [{ week: found }, now] = await Promise.all([api.readTimetableFile(formWith(file)), api.timetable(timetableChild).catch(() => null)]);
        if (!Object.values(found).some((p) => p.length)) setError("Buddy couldn't find any periods in that file. Try a clearer photo or the PDF.");
        else {
          setWeek(found);
          setCurrent(now);
        }
      }
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setReading(false);
    }
  }

  async function addEvents() {
    const chosen = (rows ?? []).filter((r) => r.keep).map(({ keep: _k, editing: _e, ...e }) => e);
    if (!chosen.length) return setError("Tick at least one thing to add.");
    setSaving(true);
    try {
      const { added, already } = await api.addEvents(chosen);
      const first = [...chosen].sort((a, b) => a.date.localeCompare(b.date))[0];
      const was = already ? ` ${already} ${already === 1 ? "was" : "were"} already on the calendar, so ${already === 1 ? "it wasn't" : "they weren't"} added again.` : "";
      setDone({
        title: added ? `Added ${added} ${added === 1 ? "event" : "events"}` : "Nothing new to add",
        text: added ? `From ${file?.name}. The first is ${first.title} on ${dayHeading(first.date)}.${was}` : `Everything in ${file?.name} is already on the calendar.`,
      });
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function saveTimetable() {
    if (!week) return;
    setSaving(true);
    try {
      await api.saveTimetable(timetableChild, week, file?.name ?? "");
      const count = Object.values(week).reduce((n, p) => n + p.length, 0);
      const days = Object.entries(week).filter(([, p]) => p.length).map(([d]) => DAY_NAMES[d]);
      setDone({
        title: "Saved",
        text: `${timetableChild}'s timetable now has ${count} periods across ${days[0]}–${days[days.length - 1]}, from ${file?.name}. Buddy uses it from now on.`,
      });
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const change = (i: number, patch: Partial<Row>) => setRows((all) => all?.map((r, j) => (j === i ? { ...r, ...patch } : r)) ?? null);
  const kept = (rows ?? []).filter((r) => r.keep).length;
  const pastCount = (rows ?? []).filter(isPast).length;
  const lastDate = (rows ?? []).map((r) => r.end_date || r.date).filter(isIsoDate).sort().pop() ?? "";
  const periodCount = week ? Object.values(week).reduce((n, p) => n + p.length, 0) : 0;
  const currentCount = current ? Object.values(current.week).reduce((n, p) => n + p.length, 0) : 0;

  // ---- 3. Saved ----
  if (done) {
    return (
      <Page>
        <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
          <BackLink label="Calendar" fallback="/calendar" />
          <View style={s.saved} accessibilityRole="alert">
            <View style={s.savedTick}><Ionicons name="checkmark" size={18} color={colors.paper} /></View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={s.savedTitle}>{done.title}</Text>
              <Text style={s.savedText}>{done.text}</Text>
            </View>
          </View>
          <SectionHeading>What's next</SectionHeading>
          {kind === "timetable" ? (
            <>
              <Pressable accessibilityRole="link" onPress={() => router.replace({ pathname: "/calendar/timetable", params: { name: timetableChild } })} style={styles.row}>
                <Text style={[styles.rowText, { flex: 1 }]}>See {timetableChild}'s timetable</Text><Text style={styles.chevron}>›</Text>
              </Pressable>
              {kids.filter((k) => k.name !== timetableChild).map((k) => (
                <Pressable key={k.name} accessibilityRole="link" onPress={() => { setDone(null); setWeek(null); setFile(null); setChild(k.name); }} style={styles.row}>
                  <Text style={[styles.rowText, { flex: 1 }]}>Upload {k.name}'s timetable</Text><Text style={styles.chevron}>›</Text>
                </Pressable>
              ))}
            </>
          ) : (
            <Pressable accessibilityRole="link" onPress={() => router.replace("/calendar")} style={styles.row}>
              <Text style={[styles.rowText, { flex: 1 }]}>See the calendar</Text><Text style={styles.chevron}>›</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="link" onPress={() => { setDone(null); setRows(null); setWeek(null); setFile(null); setKind(kind === "calendar" ? "timetable" : "calendar"); }} style={styles.row}>
            <Text style={[styles.rowText, { flex: 1 }]}>{kind === "calendar" ? "Upload a timetable too" : "Upload the school calendar too"}</Text><Text style={styles.chevron}>›</Text>
          </Pressable>
        </ScrollView>
      </Page>
    );
  }

  // ---- 2b. Check a timetable ----
  if (week) {
    return (
      <Page>
        <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 14 }}>
          <Pressable onPress={() => setWeek(null)}><Text style={styles.link}>‹ Upload</Text></Pressable>
          <Text style={[styles.title, { fontSize: 30 }]}>Check {timetableChild}'s timetable</Text>
          <Text style={styles.body}>Buddy read <Text style={{ fontFamily: font.semibold, color: colors.ink }}>{file?.name}</Text>. Tap a day to look through it.</Text>
          <View>
            {Object.entries(week).map(([d, periods]) => (
              <View key={d} style={[styles.row, { flexDirection: "column", alignItems: "stretch" }]}>
                <Pressable accessibilityRole="button" aria-expanded={openDay === d} onPress={() => setOpenDay(openDay === d ? null : d)} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <Text style={[s.dayName, !periods.length && { color: colors.faint }]}>{DAY_NAMES[d]}</Text>
                  <Text style={[styles.rowMeta, { flex: 1 }]}>{periods.length ? schoolSummary(periods) : "No school"}</Text>
                  {periods.length ? <Text style={styles.chevron}>{openDay === d ? "⌄" : "›"}</Text> : null}
                </Pressable>
                {openDay === d ? (
                  <View style={s.chips}>
                    {periods.map((p, i) => (
                      <Text key={i} style={[s.periodChip, { backgroundColor: BLOCK[p.kind].bg }]}>{niceTime(p.start)} {p.name}</Text>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
          </View>
          {currentCount ? (
            <Text style={s.replaces}>This replaces {timetableChild}'s current timetable ({currentCount} periods{current?.source ? `, from ${current.source}` : ""}).</Text>
          ) : null}
          <ErrorText>{error}</ErrorText>
          <Button title={`Save ${periodCount} periods`} onPress={saveTimetable} busy={saving} />
          <Button title="Cancel" kind="quiet" onPress={() => setWeek(null)} />
        </ScrollView>
      </Page>
    );
  }

  // ---- 1. What is it? / 2a. Check events ----
  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackLink label="Calendar" fallback="/calendar" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Upload a file</Text>
          <Text style={styles.body}>Buddy reads it and shows you what it found. Nothing changes until you check it and save.</Text>
        </View>

        {rows === null ? (
          <>
            <View style={{ gap: 8 }}>
              <Text style={styles.label}>What is it?</Text>
              {([
                ["calendar", "School calendar", "Holidays, exams, events, meetings — added to the calendar"],
                ["timetable", "Timetable", "A child's weekly periods — replaces their timetable"],
              ] as const).map(([id, title, sub]) => (
                <Pressable key={id} accessibilityRole="radio" aria-checked={kind === id} onPress={() => setKind(id)} style={[s.choice, kind === id && s.choiceOn]}>
                  <View style={[s.radio, kind === id && s.radioOn]}>{kind === id ? <View style={s.radioDot} /> : null}</View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.choiceTitle}>{title}</Text>
                    <Text style={styles.rowMeta}>{sub}</Text>
                  </View>
                </Pressable>
              ))}
            </View>

            <View style={{ gap: 8 }}>
              <Text style={styles.label}>{kind === "timetable" ? "Whose timetable?" : "Who is it for?"}</Text>
              <View style={s.chips}>
                {kind === "calendar" ? (
                  <Pressable accessibilityRole="button" aria-pressed={!who.length} onPress={() => setWho([])} style={[s.chip, !who.length && s.chipOn]}>
                    <Text style={[s.chipText, !who.length && { color: colors.paper }]}>Whole family</Text>
                  </Pressable>
                ) : null}
                {(kind === "timetable" ? kids : members).map((m) => {
                  const on = kind === "timetable" ? timetableChild === m.name : who.includes(m.name);
                  return (
                    <Pressable
                      key={m.name}
                      accessibilityRole="button"
                      aria-pressed={on}
                      onPress={() => (kind === "timetable" ? setChild(m.name) : setWho(on ? who.filter((w) => w !== m.name) : [...who, m.name]))}
                      style={[s.chip, on && s.chipOn]}
                    >
                      <View style={[s.dot, { backgroundColor: m.colour }]} />
                      <Text style={[s.chipText, on && { color: colors.paper }]}>{m.name}{m.className ? ` · ${m.className}` : ""}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Pressable accessibilityRole="button" onPress={choose} style={s.pick}>
              <Ionicons name={file ? "document-text-outline" : "cloud-upload-outline"} size={22} color={colors.ink} />
              <Text style={[styles.rowText, { flex: 1 }]} numberOfLines={1}>{file ? file.name : "Choose a PDF or photo"}</Text>
              <Text style={styles.link}>{file ? "Change" : "Choose"}</Text>
            </Pressable>

            <ErrorText>{error}</ErrorText>
            <Button title={reading ? "Buddy is reading…" : "Read it"} onPress={read} busy={reading} />
            <Text style={[styles.rowMeta, { textAlign: "center" }]}>
              {reading ? "This can take a minute or two for photos on the small local model." : "School timetable PDFs are read exactly, on your own server, in a second. Photos take longer."}
            </Text>
          </>
        ) : (
          <View style={{ gap: 4 }}>
            <SectionHeading>Buddy found {rows.length} in {file?.name} · untick anything wrong, tap a row to fix it</SectionHeading>
            {pastCount ? (
              <Text style={[s.replaces, { marginVertical: 6 }]}>
                {pastCount === rows.length
                  ? `All of these dates have already passed (the last is ${dayHeading(lastDate)}). This looks like an old calendar, so nothing is ticked.`
                  : `${pastCount} of these ${pastCount === 1 ? "date has" : "dates have"} already passed, so ${pastCount === 1 ? "it is" : "they are"} unticked.`}
              </Text>
            ) : null}
            {rows.map((r, i) => (
              <View key={i} style={[styles.row, { alignItems: "flex-start" }]}>
                <Pressable accessibilityRole="checkbox" aria-checked={r.keep} aria-label={`Add ${r.title}`} onPress={() => change(i, { keep: !r.keep })} style={[s.tick, r.keep && s.tickOn]} hitSlop={10}>
                  {r.keep ? <Ionicons name="checkmark" size={14} color={colors.paper} /> : null}
                </Pressable>
                {r.editing ? (
                  <View style={{ flex: 1, gap: 6 }}>
                    <TextInput value={r.title} onChangeText={(v) => change(i, { title: v })} style={s.edit} aria-label="What" />
                    <TextInput value={r.date} onChangeText={(v) => change(i, { date: v })} style={s.edit} aria-label="Date (YYYY-MM-DD)" />
                    <TextInput value={r.end_date ?? ""} onChangeText={(v) => change(i, { end_date: v })} style={s.edit} placeholder="Until (YYYY-MM-DD, optional)" aria-label="Until" />
                    <TextInput value={r.time ?? ""} onChangeText={(v) => change(i, { time: v })} style={s.edit} placeholder="Time, like 08:00 (optional)" aria-label="Time" />
                    <Pressable onPress={() => change(i, { editing: false })}><Text style={styles.link}>Done</Text></Pressable>
                  </View>
                ) : (
                  <Pressable accessibilityRole="button" aria-label={`Fix ${r.title}`} onPress={() => change(i, { editing: true })} style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.rowText, !r.keep && { color: colors.faint, textDecorationLine: "line-through" }]}>{r.title}</Text>
                    <Text style={styles.rowMeta}>
                      {[/^\d{4}-\d{2}-\d{2}$/.test(r.date) ? dayHeading(r.date) : r.date, r.end_date ? `until ${dayHeading(r.end_date)}` : "", niceTime(r.time), r.place, r.note, r.link ? `link: ${r.link}` : ""].filter(Boolean).join(" · ")}
                    </Text>
                  </Pressable>
                )}
              </View>
            ))}
            <ErrorText>{error}</ErrorText>
            <View style={{ paddingTop: 12, gap: 10 }}>
              <Button title={`Add ${kept} to the calendar`} onPress={addEvents} busy={saving} />
              <Button title="Read a different file" kind="outline" onPress={() => { setRows(null); setFile(null); setError(""); }} />
            </View>
          </View>
        )}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  choice: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper },
  choiceOn: { borderWidth: 2, borderColor: colors.ink },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.red },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.red },
  choiceTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 4 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pick: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, backgroundColor: colors.paper, borderWidth: 1, borderColor: "#C9C3B6", borderStyle: "dashed", borderRadius: 12 },
  tick: { width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: colors.faint, alignItems: "center", justifyContent: "center", marginTop: 2 },
  tickOn: { backgroundColor: colors.red, borderColor: colors.red },
  edit: { fontFamily: font.regular, fontSize: 15, color: colors.ink, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  dayName: { width: 44, fontFamily: font.bold, fontSize: 16, color: colors.ink },
  periodChip: { fontFamily: font.regular, fontSize: 12, color: colors.ink, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: "hidden" },
  replaces: { fontFamily: font.regular, fontSize: 14, color: "#6A4B00", backgroundColor: "#FFF4D6", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  saved: { flexDirection: "row", gap: 12, backgroundColor: "#E3F1E8", borderRadius: 14, padding: 14 },
  savedTick: { width: 28, height: 28, borderRadius: 14, backgroundColor: "#1E6B3C", alignItems: "center", justifyContent: "center" },
  savedTitle: { fontFamily: font.bold, fontSize: 16, color: "#1E6B3C" },
  savedText: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: "#1F3D2A" },
});
