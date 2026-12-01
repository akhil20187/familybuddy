// Month: the family's overall view (design: F-Calendar, revised in G-Month).
// - Person chips, kids first. Picking a child shows "Aarav · Class 4A · Timetable ›".
// - The month with a dot per person; a multi-day event dots every day it covers.
// - "‹ October · Today · December ›" under the grid, or swipe the grid.
// - Below: the next 14 days, with each child's school day as one row.
// - Tap a date → that Day. The + opens: New event · New weekly class · Upload a file.
// - At the bottom: "See this on your phone's calendar" (Phone calendar).
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Linking, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type CalEvent } from "@/lib/api";
import { addDays, dayHeading, fromIso, iso, monthWeeks, niceTime, safeLink, today } from "@/lib/dates";
import { colourFor, useFamily } from "@/lib/family";
import { holidayOn, periodsOn, schoolSummary, useTimetables } from "@/lib/school";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { ErrorText, Page, styles } from "@/lib/ui";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const monthName = (y: number, m: number) => new Date(y, m, 1).toLocaleDateString(undefined, { month: "long" });

export default function Calendar() {
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const kids = members.filter((m) => m.kind === "kid");
  const { byKid } = useTimetables(kids.map((k) => k.name));
  const now = new Date();
  const [month, setMonth] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [filter, setFilter] = useState<string>("Everyone");
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState("");

  const first = iso(new Date(month.y, month.m, 1));
  const last = iso(new Date(month.y, month.m + 1, 0));
  // The list below runs 14 days from today (or from the 1st, in another month), past the month's end.
  const listStart = today() >= first && today() <= last ? today() : first;
  const listEnd = addDays(listStart, 13);
  const loadFrom = first < listStart ? first : listStart;
  const loadTo = last > listEnd ? last : listEnd;

  const load = useCallback(async () => {
    try {
      setEvents(await api.calendar(loadFrom, loadTo));
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [loadFrom, loadTo]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const step = (n: number) => setMonth(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));
  const goToday = () => setMonth({ y: now.getFullYear(), m: now.getMonth() });
  const isThisMonth = month.y === now.getFullYear() && month.m === now.getMonth();

  // Swipe the grid left or right for the next or previous month.
  const swipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 20 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_e, g) => {
        if (g.dx < -50) step(1);
        else if (g.dx > 50) step(-1);
      },
    }),
  ).current;

  const picked = members.find((m) => m.name === filter);
  const shown = useMemo(() => {
    const all = events ?? [];
    if (filter === "Everyone") return all;
    const name = filter === "Just me" ? me?.name ?? "" : filter;
    return all.filter((e) => !e.who.length || e.who.some((w) => w.toLowerCase() === name.toLowerCase()));
  }, [events, filter, me]);

  // Every day each event covers (a holiday from 24 Dec to 1 Jan dots all of them).
  const byDay = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of shown) {
      const end = e.end_date && e.end_date > e.date ? e.end_date : e.date;
      for (let d = e.date, n = 0; d <= end && n < 60; d = addDays(d, 1), n++) map.set(d, [...(map.get(d) ?? []), e]);
    }
    return map;
  }, [shown]);

  const listDays = Array.from({ length: 14 }, (_, i) => addDays(listStart, i));
  const kidsShown = kids.filter((k) => filter === "Everyone" || filter === k.name);
  const chips = ["Everyone", ...members.filter((m) => !m.isMe).map((m) => m.name), "Just me"];

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 12 }}>
        <View style={s.header}>
          <Text style={styles.title}>
            {monthName(month.y, month.m)}
            {month.y !== now.getFullYear() ? ` ${month.y}` : ""}
          </Text>
          <Pressable accessibilityRole="button" aria-label="Add" onPress={() => setMenu(true)} style={s.plus}>
            <Ionicons name="add" size={26} color={colors.paper} />
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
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

        {picked && picked.kind === "kid" ? (
          <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/calendar/timetable", params: { name: picked.name } })} style={s.kidLine}>
            <View style={[s.chipDot, { backgroundColor: picked.colour }]} />
            <Text style={s.kidText}>{picked.name}{picked.className ? ` · Class ${picked.className}` : ""}</Text>
            <Text style={styles.link}>Timetable ›</Text>
          </Pressable>
        ) : null}

        <View {...swipe.panHandlers}>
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
                const dots = [...new Set((byDay.get(day) ?? []).map((e) => colourFor(e.who, members)))].slice(0, 3);
                return (
                  <Pressable key={i} accessibilityRole="button" aria-label={dayHeading(day)} onPress={() => router.push({ pathname: "/calendar/day", params: { date: day } })} style={s.cell}>
                    <View style={[s.num, isToday && s.numToday]}>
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

        <View style={s.monthBar}>
          <Pressable accessibilityRole="button" onPress={() => step(-1)} hitSlop={8}>
            <Text style={styles.link}>‹ {monthName(month.m === 0 ? month.y - 1 : month.y, (month.m + 11) % 12)}</Text>
          </Pressable>
          {isThisMonth ? (
            <Text style={s.barHint}>Swipe for other months</Text>
          ) : (
            <Pressable accessibilityRole="button" onPress={goToday} hitSlop={8}>
              <Text style={styles.link}>Today</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="button" onPress={() => step(1)} hitSlop={8}>
            <Text style={styles.link}>{monthName(month.m === 11 ? month.y + 1 : month.y, (month.m + 1) % 12)} ›</Text>
          </Pressable>
        </View>

        <ErrorText>{error}</ErrorText>
        {events === null && !error ? <ActivityIndicator color={colors.red} /> : null}

        {events
          ? listDays.map((day, i) => {
              const school = kidsShown
                .map((k) => ({ kid: k, periods: holidayOn(events, k.name, day) ? [] : periodsOn(byKid[k.name], day) }))
                .filter((x) => x.periods.length && (day === today() || day === addDays(today(), 1)));
              const dayEvents = byDay.get(day) ?? [];
              if (!school.length && !dayEvents.length) return null;
              return (
                <View key={day} style={{ gap: 8 }}>
                  <Pressable onPress={() => router.push({ pathname: "/calendar/day", params: { date: day } })}>
                    <Text style={[s.dayHead, i > 0 && day !== today() && s.dayHeadRule]}>{dayHeading(day)}</Text>
                  </Pressable>
                  {school.map(({ kid, periods }) => (
                    <Pressable
                      key={kid.name}
                      accessibilityRole="link"
                      onPress={() => router.push({ pathname: "/calendar/timetable", params: { name: kid.name, date: day } })}
                      style={s.event}
                    >
                      <View style={[s.bar, { backgroundColor: kid.colour }]} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.eventTitle}>{kid.name} · School</Text>
                        <Text style={s.eventMeta}>{schoolSummary(periods)}</Text>
                      </View>
                      <Text style={styles.chevron}>›</Text>
                    </Pressable>
                  ))}
                  {dayEvents.map((e) => (
                    <Pressable key={e.id + day} accessibilityRole="button" onPress={() => router.push({ pathname: "/calendar/event", params: { id: e.id } })} style={s.event}>
                      <View style={[s.bar, { backgroundColor: colourFor(e.who, members) }]} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.eventTitle}>
                          {e.kind === "birthday" ? "🎂 " : e.kind === "anniversary" ? "💍 " : ""}
                          {e.who.length ? `${e.who.join(", ")} · ${e.title}` : e.title}
                        </Text>
                        <Text style={s.eventMeta}>
                          {[
                            e.time ? niceTime(e.time) : e.end_date ? `until ${dayHeading(e.end_date)}` : "All day",
                            e.place,
                            e.link ? "online" : "",
                            e.repeat === "weekly" ? "every week" : e.repeat === "yearly" ? "every year" : "",
                          ].filter(Boolean).join(" · ")}
                        </Text>
                      </View>
                      {safeLink(e.link) ? (
                        <Pressable accessibilityRole="link" onPress={() => Linking.openURL(safeLink(e.link)!)} style={s.join}>
                          <Text style={s.joinText}>Join</Text>
                        </Pressable>
                      ) : e.place ? (
                        <Pressable accessibilityRole="link" onPress={() => Linking.openURL("https://maps.google.com/?q=" + encodeURIComponent(e.place!))} style={s.map}>
                          <Text style={s.mapText}>Map</Text>
                        </Pressable>
                      ) : null}
                    </Pressable>
                  ))}
                </View>
              );
            })
          : null}
        {events && listDays.every((d) => !(byDay.get(d) ?? []).length) && !kids.length ? (
          <Text style={styles.body}>Nothing in the next two weeks. Tap + to add something or upload a school calendar.</Text>
        ) : null}

        <Pressable accessibilityRole="link" onPress={() => router.push("/calendar/phone")} style={s.phoneCard}>
          <View style={s.optionIcon}>
            <Ionicons name="phone-portrait-outline" size={20} color={colors.ink} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.optionTitle}>See this on your phone's calendar</Text>
            <Text style={s.eventMeta}>iPhone, Google Calendar or Outlook</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </ScrollView>

      <Modal visible={menu} transparent animationType="slide" onRequestClose={() => setMenu(false)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setMenu(false)} style={s.scrim} />
        <View style={s.sheet}>
          <View style={s.grabber} />
          <Text style={s.sheetTitle}>Add to the family calendar</Text>
          {[
            { icon: "calendar-outline", title: "New event", sub: "Sports day, dentist, a visit", go: () => router.push({ pathname: "/calendar/event", params: { date: today() } }) },
            { icon: "repeat-outline", title: "New weekly class", sub: "Swimming every Fri, drawing every Wed", go: () => router.push({ pathname: "/calendar/event", params: { weekly: "1" } }) },
            { icon: "gift-outline", title: "New birthday or anniversary", sub: "Every year, with a reminder for everyone", go: () => router.push({ pathname: "/calendar/event", params: { kind: "birthday" } }) },
            { icon: "cloud-upload-outline", title: "Upload a file", sub: "School calendar or timetable · PDF or photo", go: () => router.push("/calendar/upload") },
          ].map((o, i) => (
            <Pressable key={o.title} accessibilityRole="button" onPress={() => { setMenu(false); o.go(); }} style={[s.option, i < 3 && s.optionRule]}>
              <View style={s.optionIcon}>
                <Ionicons name={o.icon as "add"} size={20} color={colors.ink} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.optionTitle}>{o.title}</Text>
                <Text style={s.eventMeta}>{o.sub}</Text>
              </View>
            </Pressable>
          ))}
          <Text style={[s.eventMeta, { paddingTop: 8 }]}>Or tell Buddy in Chat: "Aarvi has drawing every Wed at 5 on Zoom".</Text>
        </View>
      </Modal>
    </Page>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  plus: { marginLeft: "auto", width: 44, height: 44, borderRadius: 22, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, height: 36,
    borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  kidLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  kidText: { flex: 1, fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  week: { flexDirection: "row" },
  weekday: { flex: 1, textAlign: "center", fontFamily: font.semibold, fontSize: 12, color: colors.soft, paddingBottom: 6 },
  cell: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 4 },
  num: { width: 30, height: 26, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  numToday: { backgroundColor: colors.ink },
  numText: { fontFamily: font.regular, fontSize: 14, color: colors.ink },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  monthBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  barHint: { fontFamily: font.medium, fontSize: 13, color: colors.soft },
  dayHead: { fontFamily: font.bold, fontSize: 13, color: colors.ink, paddingTop: 4 },
  dayHeadRule: { color: colors.soft, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 },
  event: { flexDirection: "row", alignItems: "center", gap: 10 },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  eventTitle: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  eventMeta: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  join: { minHeight: 36, borderRadius: 10, backgroundColor: colors.ink, paddingHorizontal: 14, justifyContent: "center" },
  joinText: { fontFamily: font.bold, fontSize: 14, color: colors.paper },
  map: { minHeight: 36, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, paddingHorizontal: 12, justifyContent: "center" },
  mapText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  scrim: { flex: 1, backgroundColor: "rgba(26,26,26,0.35)" },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 34, gap: 4 },
  grabber: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line, marginBottom: 10 },
  sheetTitle: { fontFamily: font.semibold, fontSize: 13, color: colors.soft, paddingBottom: 4 },
  option: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 },
  optionRule: { borderBottomWidth: 1, borderBottomColor: colors.line },
  optionIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  optionTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  phoneCard: {
    flexDirection: "row", alignItems: "center", gap: 14, marginTop: 8, padding: 14,
    borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper,
  },
});
