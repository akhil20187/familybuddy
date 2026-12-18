// A kid's timetable (design: F-KidTimetable). Day: the week strip to pick a day, that day's
// periods, and that day's after-school things (dance, swimming…). Events: everything coming up
// in the family over the next month (except what grown-ups keep from the kids). Read only; grown-ups change it.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type CalEvent, type TimetableInfo } from "@/lib/api";
import { addDays, dayHeading, fromIso, niceTime, safeLink, today, updatedLabel, weekStart } from "@/lib/dates";
import { PeriodBlocks } from "@/lib/PeriodBlocks";
import { holidayOn, periodsOn } from "@/lib/school";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { WeekStrip } from "@/lib/WeekStrip";

const AHEAD_DAYS = 31;

/** One event: time (or "All day"), what, where, and Join or Map. */
function EventRow({ e, me }: { e: CalEvent; me: string }) {
  const link = safeLink(e.link);
  // Someone else's plan says whose it is ("Mama · Wedding"); the kid's own doesn't need it.
  const others = e.who.filter((w) => w.toLowerCase() !== me.toLowerCase());
  return (
    <View style={s.event}>
      <Text style={s.eventTime}>{e.time ? niceTime(e.time) : "All day"}</Text>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.eventTitle}>{others.length ? `${e.who.join(", ")} · ${e.title}` : e.title}</Text>
        <Text style={s.meta}>
          {[e.end_time ? `till ${niceTime(e.end_time)}` : "", e.place, e.repeat === "weekly" ? "every week" : "", e.note]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>
      {link ? (
        <Pressable accessibilityRole="link" onPress={() => Linking.openURL(link)} style={s.button}>
          <Text style={s.buttonText}>Join</Text>
        </Pressable>
      ) : e.place ? (
        <Pressable accessibilityRole="link" onPress={() => Linking.openURL("https://maps.google.com/?q=" + encodeURIComponent(e.place!))} style={s.button}>
          <Text style={s.buttonText}>Map</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function KidTimetable() {
  const { device } = useSession();
  const kid = device.kid!;
  const [view, setView] = useState<"day" | "events">("day");
  const [date, setDate] = useState(today());
  const [monday, setMonday] = useState(weekStart(today()));
  const [info, setInfo] = useState<TimetableInfo | null>(null);
  const [events, setEvents] = useState<CalEvent[]>([]);

  useFocusEffect(
    useCallback(() => {
      api.timetable(kid.name).then(setInfo, () => setInfo(null));
      // The server leaves out events grown-ups keep from the kids.
      api.calendar(addDays(today(), -7), addDays(today(), 200)).then(setEvents, () => {});
    }, [kid.name]),
  );

  const pick = (d: string) => {
    setDate(d);
    setMonday(weekStart(d));
  };
  const on = (d: string) =>
    events
      .filter((e) => e.date <= d && (e.end_date || e.date) >= d)
      .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const holiday = holidayOn(events, kid.name, date);
  const periods = holiday ? [] : periodsOn(info ?? undefined, date);
  const thatDay = on(date).filter((e) => e !== holiday);
  const next = events
    .filter((e) => e.school && e.tag === "Holiday" && e.date > today())
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  // The next month, day by day, only days with something on.
  const coming = Array.from({ length: AHEAD_DAYS }, (_, i) => addDays(today(), i))
    .map((d) => ({ day: d, list: on(d) }))
    .filter((d) => d.list.length);

  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.head}>
        <View style={{ gap: 2, flexShrink: 1 }}>
          <Text style={s.title}>Timetable</Text>
          <Text style={s.meta}>
            {kid.class_name ? `Class ${kid.class_name} · ` : ""}
            {view === "day" ? `week of ${fromIso(monday).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : "the next month"}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: 8 }}>
          {next ? <Text style={s.holiday}>Next holiday: {next.title}, from {dayHeading(next.date)}</Text> : null}
          <View style={s.toggle}>
            {(["day", "events"] as const).map((v) => (
              <Pressable key={v} accessibilityRole="button" aria-pressed={view === v} onPress={() => setView(v)} style={[s.toggleItem, view === v && s.toggleOn]}>
                <Text style={[s.toggleText, view === v && { fontFamily: font.semibold }]}>{v === "day" ? "Day" : "Events"}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>

      {view === "day" ? (
        <>
          <WeekStrip monday={monday} selected={date} onSelect={pick} onWeek={setMonday} dots={new Set(events.map((e) => e.date))} />
          <Text style={s.dayTitle}>
            {fromIso(date).toLocaleDateString(undefined, { weekday: "long" })}
            {date === today() ? " · today" : date === addDays(today(), 1) ? " · tomorrow" : ""}
          </Text>
          {holiday ? (
            <Text style={s.big}>No school · {holiday.title} 🎉</Text>
          ) : periods.length ? (
            <PeriodBlocks periods={periods} />
          ) : (
            <Text style={s.meta}>{fromIso(date).getDay() === 0 ? "Sunday, no school." : "No timetable for this day yet."}</Text>
          )}
          {thatDay.length ? (
            <View style={{ gap: 4 }}>
              <Text style={s.section}>Also on this day</Text>
              {thatDay.map((e) => <EventRow key={e.id + e.date} e={e} me={kid.name} />)}
            </View>
          ) : null}
          {info?.updated ? <Text style={s.small}>{updatedLabel(info.updated)}{info.source ? ` · from ${info.source}` : ""}</Text> : null}
        </>
      ) : coming.length ? (
        coming.map(({ day, list }) => (
          <View key={day} style={{ gap: 4 }}>
            <Text style={s.section}>
              {day === today() ? "Today · " : day === addDays(today(), 1) ? "Tomorrow · " : ""}
              {dayHeading(day).replace(/^(Today|Tomorrow) · /, "")}
            </Text>
            {list.map((e) => <EventRow key={e.id + day} e={e} me={kid.name} />)}
          </View>
        ))
      ) : (
        <Text style={s.meta}>Nothing coming up in the next month.</Text>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 28, paddingTop: 32, gap: 18, maxWidth: 900 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" },
  title: { fontFamily: font.display, fontSize: 44, lineHeight: 48, letterSpacing: -1.2, color: colors.ink },
  meta: { fontFamily: font.regular, fontSize: 15, color: colors.meta },
  small: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  section: { fontFamily: font.semibold, fontSize: 15, color: colors.soft, paddingTop: 6 },
  holiday: { fontFamily: font.semibold, fontSize: 15, color: "#1E6B3C", backgroundColor: "#E3F1E8", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6, overflow: "hidden" },
  dayTitle: { fontFamily: font.bold, fontSize: 20, color: colors.ink },
  big: { fontFamily: font.bold, fontSize: 20, color: colors.ink },
  toggle: { flexDirection: "row", backgroundColor: "#EDE9E0", borderRadius: 12, padding: 4 },
  toggleItem: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 9 },
  toggleOn: { backgroundColor: colors.paper },
  toggleText: { fontFamily: font.regular, fontSize: 16, color: colors.ink },
  event: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  eventTime: { width: 72, fontFamily: font.medium, fontSize: 15, color: colors.meta },
  eventTitle: { fontFamily: font.semibold, fontSize: 17, color: colors.ink },
  button: { minHeight: 40, minWidth: 64, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  buttonText: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
});
