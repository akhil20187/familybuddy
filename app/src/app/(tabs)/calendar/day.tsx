// One day (G-Day): the week strip to move between days and weeks, a "Bring tomorrow" line,
// each child's school day (open it to see the periods), then the family's events.
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type CalEvent } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { addDays, dayHeading, fromIso, niceTime, safeLink, today, weekStart } from "@/lib/dates";
import { colourFor, useFamily } from "@/lib/family";
import { PeriodBlocks } from "@/lib/PeriodBlocks";
import { bringList, holidayOn, periodsOn, schoolSummary, useTimetables } from "@/lib/school";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { ErrorText, Page, styles } from "@/lib/ui";
import { WeekStrip } from "@/lib/WeekStrip";

function bigTitle(date: string) {
  if (date === today()) return "Today";
  if (date === addDays(today(), 1)) return "Tomorrow";
  if (date === addDays(today(), -1)) return "Yesterday";
  return fromIso(date).toLocaleDateString(undefined, { weekday: "long" });
}

export default function Day() {
  const params = useLocalSearchParams<{ date?: string }>();
  const [date, setDate] = useState(params.date || today());
  const [monday, setMonday] = useState(weekStart(params.date || today()));
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const kids = members.filter((m) => m.kind === "kid");
  const { byKid } = useTimetables(kids.map((k) => k.name));
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setEvents(await api.calendar(monday, addDays(monday, 6)));
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [monday]);

  useEffect(() => {
    load();
  }, [load]);

  const pick = (d: string) => {
    setDate(d);
    setMonday(weekStart(d));
    router.setParams({ date: d });
  };

  const onDay = (events ?? []).filter((e) => e.date <= date && (e.end_date || e.date) >= date);
  const allDay = onDay.filter((e) => !e.time);
  const timed = onDay.filter((e) => e.time).sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const dots = new Set((events ?? []).map((e) => e.date));
  const school = kids.map((k) => {
    const holiday = holidayOn(events ?? [], k.name, date);
    return { kid: k, holiday, periods: holiday ? [] : periodsOn(byKid[k.name], date) };
  });
  const bring = school.flatMap(({ kid, periods }) => bringList(periods).map((b) => `${kid.name} — ${b}`));
  const isOpen = (name: string) => open[name] ?? kids.length === 1;

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 14 }}>
        <View style={s.top}>
          <BackLink label={fromIso(date).toLocaleDateString(undefined, { month: "long" })} fallback="/calendar" />
          {date !== today() ? (
            <Pressable accessibilityRole="button" onPress={() => pick(today())} hitSlop={8}>
              <Text style={styles.link}>Today</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
          <Text style={styles.title}>{bigTitle(date)}</Text>
          <Text style={s.sub}>{fromIso(date).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</Text>
        </View>

        <WeekStrip monday={monday} selected={date} onSelect={pick} onWeek={setMonday} dots={dots} />

        <ErrorText>{error}</ErrorText>
        {events === null && !error ? <ActivityIndicator color={colors.red} /> : null}

        {bring.length ? (
          <View style={s.bring}>
            <Text style={s.bringText}>
              <Text style={{ fontFamily: font.bold }}>Bring{date === addDays(today(), 1) ? " tomorrow" : ""}:</Text> {bring.join(" · ")}
            </Text>
          </View>
        ) : null}

        {allDay.map((e) => (
          <Pressable key={e.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/calendar/event", params: { id: e.id } })} style={s.row}>
            <View style={[s.bar, { backgroundColor: colourFor(e.who, members) }]} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.title}>
                {e.kind === "birthday" ? "🎂 " : e.kind === "anniversary" ? "💍 " : ""}
                {e.who.length ? `${e.who.join(", ")} · ${e.title}` : e.title}
              </Text>
              <Text style={s.meta}>{[e.end_date ? `All day, until ${dayHeading(e.end_date)}` : "All day", e.note].filter(Boolean).join(" · ")}</Text>
            </View>
          </Pressable>
        ))}

        {school.map(({ kid, periods, holiday }) =>
          holiday ? (
            <View key={kid.name} style={s.row}>
              <View style={[s.bar, { backgroundColor: kid.colour }]} />
              <Text style={[s.title, { flex: 1 }]}>{kid.name} · No school · {holiday.title}</Text>
            </View>
          ) : periods.length ? (
            <View key={kid.name} style={{ gap: 6 }}>
              <Pressable accessibilityRole="button" aria-expanded={isOpen(kid.name)} onPress={() => setOpen({ ...open, [kid.name]: !isOpen(kid.name) })} style={s.row}>
                <View style={[s.bar, { backgroundColor: kid.colour }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.title}>{kid.name} · School</Text>
                  <Text style={s.meta}>{schoolSummary(periods)}</Text>
                </View>
                <Text style={styles.link}>{isOpen(kid.name) ? "Hide" : "Show"}</Text>
              </Pressable>
              {isOpen(kid.name) ? (
                <View style={{ paddingLeft: 10, gap: 6 }}>
                  <PeriodBlocks periods={periods} compact />
                  <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/calendar/timetable", params: { name: kid.name, date } })}>
                    <Text style={[styles.link, { paddingLeft: 48 }]}>{kid.name}'s full timetable ›</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null,
        )}

        {timed.map((e) => (
          <Pressable key={e.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/calendar/event", params: { id: e.id } })} style={[s.row, s.rule]}>
            <View style={[s.bar, { backgroundColor: colourFor(e.who, members) }]} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.title}>{niceTime(e.time)} · {e.who.length ? `${e.who.join(", ")} · ${e.title}` : e.title}</Text>
              <Text style={s.meta}>{[e.end_time ? `till ${niceTime(e.end_time)}` : "", e.place, e.link ? "online" : "", e.note].filter(Boolean).join(" · ")}</Text>
            </View>
            {safeLink(e.link) ? (
              <Pressable accessibilityRole="link" onPress={() => Linking.openURL(safeLink(e.link)!)} style={s.join}>
                <Text style={s.joinText}>Join</Text>
              </Pressable>
            ) : null}
          </Pressable>
        ))}

        {events && !onDay.length && !school.some((x) => x.periods.length || x.holiday) ? (
          <Text style={styles.body}>Nothing on this day.</Text>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/calendar/event", params: { date } })}>
          <Text style={styles.link}>+ Add something on this day</Text>
        </Pressable>
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sub: { fontFamily: font.medium, fontSize: 17, color: colors.meta },
  bring: { backgroundColor: "#FFF4D6", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  bringText: { fontFamily: font.regular, fontSize: 14, color: "#6A4B00" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  rule: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  title: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  meta: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  join: { minHeight: 36, borderRadius: 10, backgroundColor: colors.ink, paddingHorizontal: 14, justifyContent: "center" },
  joinText: { fontFamily: font.bold, fontSize: 14, color: colors.paper },
});
