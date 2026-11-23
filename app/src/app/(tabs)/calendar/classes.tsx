// Kids' classes (design: F-Activities): each child's weekly classes, which are simply the
// weekly events on the family calendar. Online ones have a Link; in-person ones a Map.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type CalEvent } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { addDays, fromIso, niceTime, safeLink, today } from "@/lib/dates";
import { useFamily } from "@/lib/family";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

export default function Classes() {
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const [classes, setClasses] = useState<CalEvent[] | null>(null);
  const [error, setError] = useState("");

  // One week ahead shows every weekly class once.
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
    ...members.map((m) => ({ name: m.name, colour: m.colour, rows: (classes ?? []).filter((c) => c.who.includes(m.name)) })),
    { name: "Whole family", colour: colors.ink, rows: (classes ?? []).filter((c) => !c.who.length) },
  ].filter((g) => g.rows.length);

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 18 }}>
        <BackLink label="Calendar" fallback="/calendar" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Kids' classes</Text>
          <Text style={styles.body}>Every week, on the family calendar. Buddy sends the link 10 minutes before an online class.</Text>
        </View>
        <ErrorText>{error}</ErrorText>
        {classes === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {classes && !groups.length ? <Text style={styles.body}>No weekly classes yet.</Text> : null}

        {groups.map((g) => (
          <View key={g.name} style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={[s.dot, { backgroundColor: g.colour }]} />
              <SectionHeading>{g.name}</SectionHeading>
            </View>
            {g.rows.map((c) => {
              const link = safeLink(c.link);
              const weekday = fromIso(c.date).toLocaleDateString(undefined, { weekday: "short" });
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

const s = StyleSheet.create({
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
