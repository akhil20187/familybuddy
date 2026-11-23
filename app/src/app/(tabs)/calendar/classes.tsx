// Kids' classes (design: F-Activities / G): a "Next up" card, then each child's weekly classes,
// which are simply the weekly events on the family calendar. Classes with the same name, place
// and link are shown once ("Dance · Every Mon, Wed"). Online ones have a Link; in-person a Map.
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type CalEvent } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { addDays, dayHeading, fromIso, niceTime, safeLink, today } from "@/lib/dates";
import { useFamily } from "@/lib/family";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

export default function Classes() {
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const [classes, setClasses] = useState<CalEvent[] | null>(null);
  const [error, setError] = useState("");

  // One week ahead shows every weekly class once, on its next day.
  const load = useCallback(async () => {
    try {
      const week = await api.calendar(today(), addDays(today(), 6));
      const seen = new Set<string>();
      setClasses(week.filter((e) => e.repeat === "weekly" && !seen.has(e.id) && seen.add(e.id)));
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const groups = [
    ...members.map((m) => ({ name: m.name, colour: m.colour, rows: merged((classes ?? []).filter((c) => c.who.includes(m.name))) })),
    { name: "Whole family", colour: colors.ink, rows: merged((classes ?? []).filter((c) => !c.who.length)) },
  ].filter((g) => g.rows.length);

  // The next class from now: classes later today, then the coming days.
  const now = new Date().toTimeString().slice(0, 5);
  const next = [...(classes ?? [])]
    .filter((c) => c.date > today() || (c.time ?? "") >= now)
    .sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")))[0];
  const nextLink = safeLink(next?.link);

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 18 }}>
        <BackLink label="Calendar" fallback="/calendar" />
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={styles.title}>Kids' classes</Text>
            <Pressable accessibilityRole="button" aria-label="New weekly class" onPress={() => router.push({ pathname: "/calendar/event", params: { weekly: "1" } })} style={s.plus} hitSlop={6}>
              <Ionicons name="add" size={24} color={colors.paper} />
            </Pressable>
          </View>
          <Text style={styles.body}>Every week, on the family calendar. Buddy sends the link 10 minutes before an online class.</Text>
        </View>
        <ErrorText>{error}</ErrorText>
        {classes === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {next ? (
          <View style={s.next}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={s.nextLabel}>Next up · {dayHeading(next.date)}{next.time ? ` · ${niceTime(next.time)}` : ""}</Text>
              <Text style={s.nextTitle}>{next.who.length ? `${next.who.join(", ")} · ` : ""}{next.title}</Text>
              {next.place ? <Text style={s.nextMeta}>{next.place}</Text> : null}
            </View>
            {nextLink ? (
              <Pressable accessibilityRole="link" onPress={() => Linking.openURL(nextLink)} style={s.nextButton}>
                <Text style={s.nextButtonText}>Join</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {classes && !groups.length ? <Text style={styles.body}>No weekly classes yet.</Text> : null}

        {groups.map((g) => (
          <View key={g.name} style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={[s.dot, { backgroundColor: g.colour }]} />
              <SectionHeading>{g.name}</SectionHeading>
            </View>
            {g.rows.map(({ first: c, days }) => {
              const link = safeLink(c.link);
              const weekday = days.join(", ");
              return (
                <View key={c.id} style={[styles.row, { alignItems: "center" }]}>
                  <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/calendar/event", params: { id: c.id } })} style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Text style={s.name}>{c.title}</Text>
                      <Text style={[s.pill, link ? s.online : s.place]}>{link ? "Online" : "In person"}</Text>
                    </View>
                    <Text style={s.when}>Every {weekday}{c.time ? ` · ${niceTime(c.time)}${c.end_time ? " – " + niceTime(c.end_time) : ""}` : ""}</Text>
                    {c.place || c.note ? <Text style={styles.rowMeta}>{[c.place, c.note].filter(Boolean).join(" · ")}</Text> : null}
                  </Pressable>
                  {link ? (
                    <Pressable accessibilityRole="link" onPress={() => Linking.openURL(link)} style={s.button}>
                      <Text style={s.buttonText}>Link</Text>
                    </Pressable>
                  ) : c.place ? (
                    <Pressable accessibilityRole="link" onPress={() => Linking.openURL("https://maps.google.com/?q=" + encodeURIComponent(c.place!))} style={s.button}>
                      <Text style={s.buttonText}>Map</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))}
        <Text style={styles.rowMeta}>Or just tell Buddy: "Riya has drawing every Wed at 5 on Zoom, here's the link."</Text>
      </ScrollView>
    </Page>
  );
}

/** Same class on several days (same name, time, place and link) → one row listing the days, Mon first. */
function merged(rows: CalEvent[]) {
  const order = (d: string) => (fromIso(d).getDay() + 6) % 7;
  const byKey = new Map<string, { first: CalEvent; days: string[]; sort: number }>();
  for (const c of [...rows].sort((a, b) => order(a.date) - order(b.date))) {
    const key = [c.title.trim().toLowerCase(), c.time, c.end_time, c.place, c.link].join("|");
    const day = fromIso(c.date).toLocaleDateString(undefined, { weekday: "short" });
    const found = byKey.get(key);
    if (found) found.days.push(day);
    else byKey.set(key, { first: c, days: [day], sort: order(c.date) });
  }
  return [...byKey.values()].sort((a, b) => a.sort - b.sort || (a.first.time ?? "").localeCompare(b.first.time ?? ""));
}

const s = StyleSheet.create({
  plus: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
  next: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.ink, borderRadius: 16, padding: 16 },
  nextLabel: { fontFamily: font.bold, fontSize: 12, letterSpacing: 0.5, color: "#F2B8A8", textTransform: "uppercase" },
  nextTitle: { fontFamily: font.bold, fontSize: 18, color: colors.paper },
  nextMeta: { fontFamily: font.regular, fontSize: 14, color: "#D8D3C8" },
  nextButton: { minHeight: 40, borderRadius: 12, backgroundColor: colors.red, paddingHorizontal: 16, justifyContent: "center" },
  nextButtonText: { fontFamily: font.bold, fontSize: 15, color: colors.paper },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  pill: { fontFamily: font.bold, fontSize: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, overflow: "hidden" },
  online: { backgroundColor: "#E6EEF8", color: "#1F4E87" },
  place: { backgroundColor: "#E3F1E8", color: "#1E6B3C" },
  when: { fontFamily: font.medium, fontSize: 14, color: colors.ink },
  button: {
    minHeight: 44, minWidth: 64, borderRadius: 12, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.paper, alignItems: "center", justifyContent: "center", paddingHorizontal: 12,
  },
  buttonText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
});
