// A kid's Today (design: F-Kid): today's or tomorrow's school day, what to take to school,
// after-school classes, and a big box to ask Buddy or say what ran out.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { api, type CalEvent, type FoodDay, type MealDay, type TimetableInfo } from "@/lib/api";
import { Composer } from "@/lib/Composer";
import { addDays, fromIso, niceTime, safeLink, today } from "@/lib/dates";
import { sayInChat } from "@/lib/pendingSay";
import { bringList, holidayOn, periodsOn } from "@/lib/school";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { ErrorText } from "@/lib/ui";

export default function KidToday() {
  const { device } = useSession();
  const kid = device.kid!;
  const { width } = useWindowDimensions();
  const twoColumns = width >= 960;
  const [which, setWhich] = useState<"today" | "tomorrow">("today");
  const [info, setInfo] = useState<TimetableInfo | null>(null);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [packed, setPacked] = useState<Record<string, boolean>>({});
  const [food, setFood] = useState<Record<string, FoodDay>>({});
  const [meals, setMeals] = useState<Record<string, MealDay>>({});
  const [ask, setAsk] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const day = which === "today" ? today() : addDays(today(), 1);

  useFocusEffect(
    useCallback(() => {
      api.timetable(kid.name).then(setInfo, () => setInfo(null));
      api.calendar(today(), addDays(today(), 1)).then(setEvents, () => {});
      api.food(today(), addDays(today(), 1)).then((w) => setFood(w.days), () => {});
      api.meals(today(), addDays(today(), 1)).then((m) => setMeals(m.days), () => {});
    }, [kid.name]),
  );

  async function sendAsk() {
    const text = ask.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    try {
      const chat = await api.newChat();
      sayInChat(chat.id, text);
      setAsk("");
      router.replace({ pathname: "/kid/chats", params: { open: String(chat.id) } });
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSending(false);
    }
  }

  const holiday = holidayOn(events, kid.name, day);
  const periods = holiday ? [] : periodsOn(info ?? undefined, day);
  const bring = bringList(periods);
  const onDay = events.filter((e) => e.date <= day && (e.end_date || e.date) >= day && e !== holiday);
  const classes = onDay.filter((e) => e.time).sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const allDay = onDay.filter((e) => !e.time);
  const done = bring.filter((b) => packed[day + b]).length;

  const timetable = (
    <View style={{ gap: 10 }}>
      <Text style={s.section}>Timetable</Text>
      {holiday ? (
        <Text style={s.big}>No school · {holiday.title} 🎉</Text>
      ) : periods.length ? (
        <View style={{ gap: 2 }}>
          {periods.map((p, i) => (
            <View key={i} style={s.period}>
              <Text style={s.time}>{niceTime(p.start)}</Text>
              <View style={{ flex: 1 }}>
                <Text style={s.periodName}>{p.name}</Text>
                {p.detail ? <Text style={s.meta}>{p.detail}</Text> : null}
              </View>
            </View>
          ))}
        </View>
      ) : (
        <Text style={s.meta}>{fromIso(day).getDay() === 0 ? "It's Sunday, no school." : "No timetable for this day yet."}</Text>
      )}
      {classes.map((c) => {
        const link = safeLink(c.link);
        return (
          <View key={c.id} style={s.card}>
            <Text style={s.cardLabel}>{c.who.some((w) => w.toLowerCase() === kid.name.toLowerCase()) ? "AFTER SCHOOL" : "AT HOME"}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.cardTitle}>{c.who.some((w) => w.toLowerCase() !== kid.name.toLowerCase()) ? `${c.who.join(", ")} · ${c.title}` : c.title}</Text>
                <Text style={s.meta}>{[niceTime(c.time), c.place, link ? "online" : ""].filter(Boolean).join(" · ")}</Text>
              </View>
              {link ? (
                <Pressable accessibilityRole="link" onPress={() => Linking.openURL(link)}>
                  <Text style={s.join}>Join</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );

  const side = (
    <View style={{ gap: 14 }}>
      {bring.length ? (
        <View style={s.card}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={s.cardTitle}>Take to school</Text>
            <Text style={s.cardTitle}>{done}/{bring.length}</Text>
          </View>
          <Text style={s.meta}>From the timetable</Text>
          {bring.map((b) => {
            const on = Boolean(packed[day + b]);
            return (
              <Pressable key={b} accessibilityRole="checkbox" aria-checked={on} onPress={() => setPacked({ ...packed, [day + b]: !on })} style={s.tick}>
                <View style={[s.box, on && s.boxOn]}>{on ? <Text style={s.boxMark}>✓</Text> : null}</View>
                <Text style={[s.periodName, on && { color: colors.meta, textDecorationLine: "line-through" }]}>{b}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {/* Food in school and at home: always both, so it's clear when a day has nothing yet. */}
      <Pressable accessibilityRole="link" onPress={() => router.replace("/kid/food")} style={s.card}>
        <Text style={s.cardTitle}>Food in school</Text>
        {holiday ? (
          <Text style={s.meta}>No school {which}.</Text>
        ) : food[day] ? (
          (["breakfast", "snack", "lunch"] as const).filter((m) => food[day][m]).map((m) => (
            <View key={m} style={{ flexDirection: "row", gap: 12 }}>
              <Text style={[s.meta, { width: 80 }]}>{m[0].toUpperCase() + m.slice(1)}</Text>
              <Text style={[s.periodName, { flex: 1 }]}>{food[day][m]}</Text>
            </View>
          ))
        ) : (
          <Text style={s.meta}>No school menu for {which} yet.</Text>
        )}
      </Pressable>
      <View style={s.card}>
        <Text style={s.cardTitle}>Meals at home</Text>
        {meals[day] ? (
          (["breakfast", "lunch", "dinner"] as const).filter((m) => meals[day][m]).map((m) => (
            <View key={m} style={{ flexDirection: "row", gap: 12 }}>
              <Text style={[s.meta, { width: 80 }]}>{m[0].toUpperCase() + m.slice(1)}</Text>
              <Text style={[s.periodName, { flex: 1 }]}>{meals[day][m]}</Text>
            </View>
          ))
        ) : (
          <Text style={s.meta}>Nothing planned at home {which} yet.</Text>
        )}
      </View>
      {allDay.length ? (
        <View style={s.card}>
          <Text style={s.cardTitle}>Also on {which}</Text>
          {allDay.map((e) => (
            <Text key={e.id} style={s.periodName}>• {e.who.some((w) => w.toLowerCase() !== kid.name.toLowerCase()) ? `${e.who.join(", ")} · ${e.title}` : e.title}</Text>
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.page}>
        <View style={s.head}>
          <View style={{ gap: 2, flexShrink: 1 }}>
            <Text style={s.title}>{which === "today" ? "Today" : "Tomorrow"}</Text>
            <Text style={s.meta}>
              {fromIso(day).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
              {kid.class_name ? ` · Class ${kid.class_name}` : ""}
            </Text>
          </View>
          <View style={s.toggle}>
            {(["today", "tomorrow"] as const).map((w) => (
              <Pressable key={w} accessibilityRole="button" aria-pressed={which === w} onPress={() => setWhich(w)} style={[s.toggleItem, which === w && s.toggleOn]}>
                <Text style={[s.toggleText, which === w && { fontFamily: font.semibold }]}>{w === "today" ? "Today" : "Tomorrow"}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        {twoColumns ? (
          <View style={{ flexDirection: "row", gap: 24 }}>
            <View style={{ flex: 1.1 }}>{timetable}</View>
            <View style={{ flex: 1 }}>{side}</View>
          </View>
        ) : (
          <View style={{ gap: 20 }}>
            {side}
            {timetable}
          </View>
        )}
      </ScrollView>
      <View style={s.askWrap}>
        <ErrorText>{error}</ErrorText>
        <Composer value={ask} onChange={setAsk} onSend={sendAsk} busy={sending} attach={false} placeholder="Ask Buddy, or say what ran out…" />
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { padding: 28, paddingTop: 32, gap: 24, maxWidth: 1100 },
  head: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap" },
  title: { fontFamily: font.display, fontSize: 44, lineHeight: 48, letterSpacing: -1.2, color: colors.ink },
  section: { fontFamily: font.semibold, fontSize: 15, color: colors.soft },
  big: { fontFamily: font.bold, fontSize: 20, color: colors.ink },
  meta: { fontFamily: font.regular, fontSize: 15, color: colors.meta },
  period: { flexDirection: "row", gap: 14, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  time: { width: 72, fontFamily: font.medium, fontSize: 15, color: colors.meta, paddingTop: 2 },
  periodName: { fontFamily: font.semibold, fontSize: 17, color: colors.ink },
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 16, gap: 8 },
  cardLabel: { fontFamily: font.bold, fontSize: 12, letterSpacing: 0.5, color: colors.soft },
  cardTitle: { fontFamily: font.bold, fontSize: 18, color: colors.ink },
  join: { fontFamily: font.semibold, fontSize: 16, color: colors.redText, textDecorationLine: "underline" },
  tick: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.line },
  box: { width: 28, height: 28, borderRadius: 6, borderWidth: 2, borderColor: colors.faint, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.done, borderColor: colors.done },
  boxMark: { color: colors.paper, fontFamily: font.bold, fontSize: 16 },
  toggle: { flexDirection: "row", backgroundColor: "#EDE9E0", borderRadius: 12, padding: 4 },
  toggleItem: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 9 },
  toggleOn: { backgroundColor: colors.paper },
  toggleText: { fontFamily: font.regular, fontSize: 16, color: colors.ink },
  askWrap: { paddingHorizontal: 28, paddingBottom: 16, maxWidth: 1100 },
});
