// The family calendar (design: F-Calendar): the month with a dot per person, filter chips,
// and the days below with each event. Upload a school calendar, or tap + to add one by hand.
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type CalEvent } from "@/lib/api";
import { dayHeading, fromIso, iso, monthWeeks, niceTime, safeLink, today } from "@/lib/dates";
import { colourFor, useFamily } from "@/lib/family";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { ErrorText, Page, styles } from "@/lib/ui";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

export default function Calendar() {
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const now = new Date();
  const [month, setMonth] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [filter, setFilter] = useState<string>("Everyone");
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState("");

  const first = iso(new Date(month.y, month.m, 1));
  const last = iso(new Date(month.y, month.m + 1, 0));

  const load = useCallback(async () => {
    try {
      setEvents(await api.calendar(first, last));
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [first, last]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const shown = useMemo(() => {
    const all = events ?? [];
    if (filter === "Everyone") return all;
    const name = filter === "Just me" ? me?.name ?? "" : filter;
    // An event for nobody in particular is for the whole family, so it shows for everyone.
    return all.filter((e) => !e.who.length || e.who.some((w) => w.toLowerCase() === name.toLowerCase()));
  }, [events, filter, me]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of shown) map.set(e.date, [...(map.get(e.date) ?? []), e]);
    return map;
  }, [shown]);

  // The list below the month: from the picked day (or today, in this month) to the month's end.
  const startList = picked ?? (today() >= first && today() <= last ? today() : first);
  const listDays = [...byDay.keys()].filter((d) => d >= startList).sort();

  const monthName = new Date(month.y, month.m, 1).toLocaleDateString(undefined, { month: "long", year: month.y === now.getFullYear() ? undefined : "numeric" });
  const step = (n: number) => {
    setPicked(null);
    setMonth(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));
  };
  const chips = ["Everyone", ...members.filter((m) => !m.isMe).map((m) => m.name), "Just me"];

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 14 }}>
        <View style={s.header}>
          <Text style={styles.title}>{monthName}</Text>
          <View style={{ flexDirection: "row", gap: 8, marginLeft: "auto" }}>
            <Pressable accessibilityRole="button" aria-label="Upload a school calendar" onPress={() => router.push("/calendar/upload")} style={s.upload}>
              <Ionicons name="cloud-upload-outline" size={18} color={colors.ink} />
              <Text style={s.uploadText}>Upload</Text>
            </Pressable>
            <Pressable accessibilityRole="button" aria-label="Add an event" onPress={() => router.push({ pathname: "/calendar/event", params: { date: picked ?? today() } })} style={s.plus}>
              <Ionicons name="add" size={26} color={colors.paper} />
            </Pressable>
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {chips.map((c) => {
            const on = filter === c;
            const colour = members.find((m) => m.name === c)?.colour;
            return (
              <Pressable key={c} accessibilityRole="button" aria-pressed={on} onPress={() => setFilter(c)} style={[s.chip, on && s.chipOn]}>
                {colour ? <View style={[s.chipDot, { backgroundColor: colour }]} /> : null}
                <Text style={[s.chipText, on && { color: colors.paper }]}>{c}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, alignItems: "center" }}>
          <Pressable accessibilityRole="link" onPress={() => router.push("/calendar/classes")}>
            <Text style={styles.link}>Kids' classes ›</Text>
          </Pressable>
          {members.filter((m) => m.kind === "kid").map((k) => (
            <Pressable key={k.name} accessibilityRole="link" onPress={() => router.push({ pathname: "/calendar/timetable", params: { name: k.name } })}>
              <Text style={styles.link}>{k.name}'s timetable ›</Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={s.monthNav}>
          <Pressable accessibilityRole="button" aria-label="Previous month" onPress={() => step(-1)} hitSlop={10}>
            <Ionicons name="chevron-back" size={20} color={colors.soft} />
          </Pressable>
          <Pressable accessibilityRole="button" aria-label="Next month" onPress={() => step(1)} hitSlop={10}>
            <Ionicons name="chevron-forward" size={20} color={colors.soft} />
          </Pressable>
        </View>

        <View>
          <View style={s.week}>
            {WEEKDAYS.map((d, i) => (
              <Text key={i} style={s.weekday}>{d}</Text>
            ))}
          </View>
          {monthWeeks(month.y, month.m).map((week, w) => (
            <View key={w} style={s.week}>
              {week.map((day, i) => {
                if (!day) return <View key={i} style={s.cell} />;
                const isToday = day === today();
                const isPicked = day === picked;
                const dots = [...new Set((byDay.get(day) ?? []).map((e) => colourFor(e.who, members)))].slice(0, 3);
                return (
                  <Pressable key={i} accessibilityRole="button" aria-label={dayHeading(day)} onPress={() => setPicked(isPicked ? null : day)} style={s.cell}>
                    <View style={[s.num, isToday && s.numToday, isPicked && !isToday && s.numPicked]}>
                      <Text style={[s.numText, day < today() && { color: colors.faint }, isToday && { color: colors.paper, fontFamily: font.bold }]}>
                        {fromIso(day).getDate()}
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", gap: 2, height: 5 }}>
                      {dots.map((c) => (
                        <View key={c} style={[s.dot, { backgroundColor: c }]} />
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

        <ErrorText>{error}</ErrorText>
        {events === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {events && listDays.length === 0 ? (
          <Text style={styles.body}>
            Nothing {picked ? "from that day on" : "coming up"} this month. Tap + to add something, or Upload a school calendar.
          </Text>
        ) : null}

        {listDays.map((day, i) => (
          <View key={day} style={{ gap: 8 }}>
            <Text style={[s.dayHead, i > 0 && s.dayHeadRule]}>{dayHeading(day)}</Text>
            {(byDay.get(day) ?? []).map((e) => (
              <Pressable
                key={e.id + day}
                accessibilityRole="button"
                aria-label={`Edit ${e.title}`}
                onPress={() => router.push({ pathname: "/calendar/event", params: { id: e.id } })}
                style={s.event}
              >
                <View style={[s.bar, { backgroundColor: colourFor(e.who, members) }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.eventTitle}>{e.who.length ? `${e.who.join(", ")} · ${e.title}` : e.title}</Text>
                  <Text style={s.eventMeta}>
                    {[
                      e.time ? niceTime(e.time) + (e.end_time ? " – " + niceTime(e.end_time) : "") : e.end_date ? `until ${dayHeading(e.end_date)}` : "All day",
                      e.repeat === "weekly" ? "every week" : "",
                      e.place,
                      e.link ? "online" : "",
                      e.note,
                    ].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                {safeLink(e.link) ? (
                  <Pressable accessibilityRole="link" onPress={() => Linking.openURL(safeLink(e.link)!)} style={s.join}>
                    <Text style={s.joinText}>Join</Text>
                  </Pressable>
                ) : null}
              </Pressable>
            ))}
          </View>
        ))}
        {picked ? (
          <Pressable onPress={() => setPicked(null)}>
            <Text style={styles.link}>Show from {today() >= first && today() <= last ? "today" : "the start of the month"}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  upload: {
    flexDirection: "row", alignItems: "center", gap: 6, height: 44, paddingHorizontal: 12,
    backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 12,
  },
  uploadText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  plus: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, height: 36,
    borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  monthNav: { flexDirection: "row", justifyContent: "space-between", marginBottom: -8 },
  week: { flexDirection: "row" },
  weekday: { flex: 1, textAlign: "center", fontFamily: font.semibold, fontSize: 12, color: colors.soft, paddingBottom: 6 },
  cell: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 4 },
  num: { width: 30, height: 26, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  numToday: { backgroundColor: colors.ink },
  numPicked: { borderWidth: 1.5, borderColor: colors.ink },
  numText: { fontFamily: font.regular, fontSize: 14, color: colors.ink },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  dayHead: { fontFamily: font.bold, fontSize: 13, color: colors.ink, paddingTop: 6 },
  dayHeadRule: { color: colors.soft, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 },
  event: { flexDirection: "row", alignItems: "center", gap: 10 },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  eventTitle: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  eventMeta: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  join: { minHeight: 40, borderRadius: 10, backgroundColor: colors.ink, paddingHorizontal: 14, justifyContent: "center" },
  joinText: { fontFamily: font.bold, fontSize: 14, color: colors.paper },
});
