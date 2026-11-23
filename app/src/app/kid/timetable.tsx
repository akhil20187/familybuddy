// A kid's timetable (design: F-KidTimetable): the week strip to pick a day, that day's periods,
// and when the next holiday starts. Read only; grown-ups change it.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type CalEvent, type TimetableInfo } from "@/lib/api";
import { addDays, dayHeading, fromIso, today, updatedLabel, weekStart } from "@/lib/dates";
import { PeriodBlocks } from "@/lib/PeriodBlocks";
import { holidayOn, periodsOn } from "@/lib/school";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { WeekStrip } from "@/lib/WeekStrip";

export default function KidTimetable() {
  const { device } = useSession();
  const kid = device.kid!;
  const [date, setDate] = useState(today());
  const [monday, setMonday] = useState(weekStart(today()));
  const [info, setInfo] = useState<TimetableInfo | null>(null);
  const [events, setEvents] = useState<CalEvent[]>([]);

  useFocusEffect(
    useCallback(() => {
      api.timetable(kid.name).then(setInfo, () => setInfo(null));
      api.calendar(addDays(today(), -7), addDays(today(), 200)).then(setEvents, () => {});
    }, [kid.name]),
  );

  const pick = (d: string) => {
    setDate(d);
    setMonday(weekStart(d));
  };
  const holiday = holidayOn(events, kid.name, date);
  const periods = holiday ? [] : periodsOn(info ?? undefined, date);
  const next = events
    .filter((e) => e.school && e.tag === "Holiday" && e.date > today())
    .sort((a, b) => a.date.localeCompare(b.date))[0];

  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.head}>
        <View style={{ gap: 2, flexShrink: 1 }}>
          <Text style={s.title}>Timetable</Text>
          <Text style={s.meta}>{kid.class_name ? `Class ${kid.class_name} · ` : ""}week of {fromIso(monday).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</Text>
        </View>
        {next ? <Text style={s.holiday}>Next holiday: {next.title}, from {dayHeading(next.date)}</Text> : null}
      </View>
      <WeekStrip monday={monday} selected={date} onSelect={pick} onWeek={setMonday} />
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
      {info?.updated ? <Text style={s.small}>{updatedLabel(info.updated)}{info.source ? ` · from ${info.source}` : ""}</Text> : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 28, paddingTop: 32, gap: 18, maxWidth: 900 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" },
  title: { fontFamily: font.heavy, fontSize: 44, lineHeight: 48, letterSpacing: -1.2, color: colors.ink },
  meta: { fontFamily: font.regular, fontSize: 16, color: colors.meta },
  small: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  holiday: { fontFamily: font.semibold, fontSize: 15, color: "#1E6B3C", backgroundColor: "#E3F1E8", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6, overflow: "hidden" },
  dayTitle: { fontFamily: font.bold, fontSize: 20, color: colors.ink },
  big: { fontFamily: font.bold, fontSize: 20, color: colors.ink },
});
