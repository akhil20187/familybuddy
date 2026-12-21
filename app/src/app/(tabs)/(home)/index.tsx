// Today (design: F-Parent): the family's day at a glance. Recent chats, what's on today,
// each child's school day, what to bring tomorrow, the groceries, and a box to ask Buddy.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type CalEvent, type ChatThread, type FoodDay, type ListItem, type MealDay } from "@/lib/api";
import { Avatar } from "@/lib/Avatar";
import { addDays, fromIso, niceTime, today } from "@/lib/dates";
import { Composer } from "@/lib/Composer";
import { sayInChat } from "@/lib/pendingSay";
import { colourFor, useFamily } from "@/lib/family";
import { brand, useFamilyName } from "@/lib/familyName";
import { nextFoodDay, shortMenu } from "@/lib/food";
import { bringList, holidayOn, periodsOn, schoolSummary, useTimetables } from "@/lib/school";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { BuddyIcon, ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

export default function Today() {
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const familyName = useFamilyName();
  const kids = members.filter((m) => m.kind === "kid");
  const { byKid, reload: reloadTimetables } = useTimetables(kids.map((k) => k.name));
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [groceries, setGroceries] = useState<ListItem[] | null>(null);
  const [food, setFood] = useState<Record<string, FoodDay>>({});
  const [meals, setMeals] = useState<MealDay | null>(null);
  const [ask, setAsk] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // Admin only: Buddy can't answer until an AI service has a key, so Today points them to setup.
  const [needsAi, setNeedsAi] = useState(false);

  const day = today();
  const tomorrow = addDays(day, 1);

  const load = useCallback(() => {
    api.chats().then(setChats, () => {});
    api.calendar(day, tomorrow).then(setEvents, () => {});
    api.food(day, addDays(day, 7)).then((w) => setFood(w.days), () => {});
    api.meals(day, day).then((m) => setMeals(m.days[day] ?? null), () => {});
    api.lists()
      .then((all) => {
        const name = all.find((l) => l.name.toLowerCase() === "groceries")?.name;
        return name ? api.list(name).then((l) => setGroceries(l.items.filter((i) => !i.done && !i.archived))) : setGroceries([]);
      })
      .catch(() => {});
    reloadTimetables();
    if (me?.role === "admin") {
      api.ai().then((ai) => setNeedsAi(!ai.provider || (ai.provider !== "local" && !ai.keys[ai.provider])), () => {});
    }
  }, [day, tomorrow, reloadTimetables, me?.role]);
  useFocusEffect(load);

  async function sendAsk() {
    const text = ask.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    try {
      // Each thing asked from Today starts its own new chat, with a fresh start for Buddy.
      const chat = await api.newChat();
      setAsk("");
      sayInChat(chat.id, text);
      router.push({ pathname: "/chat/[id]", params: { id: String(chat.id) } });
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSending(false);
    }
  }

  const onDay = (date: string) => events.filter((e) => e.date <= date && (e.end_date || e.date) >= date);
  const todays = onDay(day).sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const school = kids.map((k) => {
    const holiday = holidayOn(events, k.name, day);
    return { kid: k, holiday, periods: holiday ? [] : periodsOn(byKid[k.name], day) };
  });
  const bags = kids
    .map((k) => ({ kid: k, off: holidayOn(events, k.name, tomorrow), periods: periodsOn(byKid[k.name], tomorrow) }))
    .filter(({ periods, off }) => periods.length || off);
  const first = me?.name.split(" ")[0] ?? "";

  return (
    <Page>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 20, gap: 20 }} keyboardShouldPersistTaps="handled">
          <View style={s.brand}>
            <BuddyIcon size={26} />
            <Text style={s.brandName}>{brand(familyName)}</Text>
            <Pressable
              accessibilityRole="link"
              aria-label="Your profile"
              onPress={() => me && router.push({ pathname: "/profile", params: { key: `user:${me.id}` } })}
              style={s.hiRow}
              hitSlop={6}
            >
              <Text style={s.hi}>Hi {first}</Text>
              {me ? <Avatar name={me.name} size={32} colour={colors.red} photoKey={`user:${me.id}`} /> : null}
            </Pressable>
          </View>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
            <Text style={styles.title}>Today</Text>
            <Text style={s.date}>{fromIso(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</Text>
          </View>

          {needsAi ? (
            <Pressable accessibilityRole="link" onPress={() => router.push("/welcome")} style={s.setup}>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={s.setupTitle}>Finish setting up Buddy</Text>
                <Text style={styles.rowMeta}>Buddy needs an AI service before it can answer. Connect one, then invite your family.</Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          ) : null}

          {/* Recent chats */}
          <View style={{ gap: 8 }}>
            <View style={s.headRow}>
              <SectionHeading>Recent chats</SectionHeading>
              <Pressable accessibilityRole="link" onPress={() => router.push("/chats")} hitSlop={8}>
                <Text style={s.allLink}>All chats</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {chats.slice(0, 4).map((c) => (
                <Pressable key={c.id} accessibilityRole="link" onPress={() => router.push({ pathname: "/chat/[id]", params: { id: String(c.id) } })} style={s.chatCard}>
                  <Text style={s.chatTitle} numberOfLines={1}>{c.title || "New chat"}</Text>
                  <Text style={s.chatLast} numberOfLines={1}>
                    {c.last ? `${c.last.sender === "me" ? "You" : "Buddy"}: ${c.last.text.replace(/\s+/g, " ")}` : "No messages yet"}
                  </Text>
                </Pressable>
              ))}
              {!chats.length ? (
                <View style={s.chatCard}>
                  <Text style={s.chatTitle}>No chats yet</Text>
                  <Text style={s.chatLast}>Ask Buddy anything below</Text>
                </View>
              ) : null}
            </ScrollView>
          </View>

          {/* Today */}
          <View style={{ gap: 2 }}>
            <SectionHeading>On today</SectionHeading>
            {school.map(({ kid, holiday, periods }) =>
              holiday || periods.length ? (
                <Pressable
                  key={kid.name}
                  accessibilityRole="link"
                  onPress={() => router.push({ pathname: "/calendar/timetable", params: { name: kid.name, date: day } })}
                  style={s.row}
                >
                  <View style={[s.bar, { backgroundColor: kid.colour }]} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.rowTitle}>{kid.name} · {holiday ? "No school" : "School"}</Text>
                    <Text style={styles.rowMeta}>{holiday ? holiday.title : schoolSummary(periods)}</Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              ) : null,
            )}
            {todays.map((e) => (
              <Pressable key={e.id} accessibilityRole="link" onPress={() => router.push({ pathname: "/calendar/event", params: { id: e.id } })} style={s.row}>
                <View style={[s.bar, { backgroundColor: colourFor(e.who, members) }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.rowTitle}>{e.who.length ? `${e.who.join(", ")} · ${e.title}` : e.title}</Text>
                  <Text style={styles.rowMeta}>{[e.time ? niceTime(e.time) : "All day", e.place].filter(Boolean).join(" · ")}</Text>
                </View>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ))}
            {!todays.length && !school.some((x) => x.holiday || x.periods.length) ? (
              <Text style={[styles.body, { paddingVertical: 8 }]}>Nothing on today.</Text>
            ) : null}
          </View>

          {/* Bags for tomorrow */}
          {bags.length ? (
            <View style={{ gap: 2 }}>
              <SectionHeading>Bags for tomorrow</SectionHeading>
              {bags.map(({ kid, off, periods }) => {
                const bring = bringList(periods);
                return (
                  <Pressable
                    key={kid.name}
                    accessibilityRole="link"
                    onPress={() => router.push({ pathname: "/calendar/day", params: { date: tomorrow } })}
                    style={s.row}
                  >
                    <View style={[s.dot, { backgroundColor: kid.colour }]} />
                    <Text style={s.kidName}>{kid.name}</Text>
                    <Text style={[styles.rowMeta, { flex: 1, textAlign: "right" }, bring.length ? s.bringText : null]} numberOfLines={2}>
                      {off ? `No school · ${off.title}` : bring.length ? bring.join(", ") : "Usual books"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* Meals at home: tonight's dinner, or what's planned today */}
          <Pressable accessibilityRole="link" onPress={() => router.push("/meals")} style={[styles.row, { paddingVertical: 14 }]}>
            <Text style={s.rowTitle}>{meals?.dinner ? "Dinner tonight" : "Meals at home"}</Text>
            <Text style={[styles.rowMeta, { flex: 1 }]} numberOfLines={1}>
              {meals?.dinner || [meals?.breakfast, meals?.lunch].filter(Boolean).join(" · ") || "Plan this week's meals"}
            </Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>

          {/* School food: today's, or the next school day's */}
          {(() => {
            const when = nextFoodDay(food, day);
            if (!when) {
              return (
                <Pressable accessibilityRole="link" onPress={() => router.push("/food")} style={[styles.row, { paddingVertical: 14 }]}>
                  <Text style={s.rowTitle}>School food</Text>
                  <Text style={[styles.rowMeta, { flex: 1 }]} numberOfLines={1}>Add this week's menu</Text>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              );
            }
            return (
              <Pressable accessibilityRole="link" onPress={() => router.push("/food")} style={[styles.row, { paddingVertical: 14 }]}>
                <Text style={s.rowTitle}>School food {when === day ? "today" : fromIso(when).toLocaleDateString(undefined, { weekday: "short" })}</Text>
                <Text style={[styles.rowMeta, { flex: 1 }]} numberOfLines={1}>{shortMenu(food[when])}</Text>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            );
          })()}

          {/* Groceries */}
          {groceries ? (
            <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/lists/[name]", params: { name: "groceries" } })} style={[styles.row, { paddingVertical: 14 }]}>
              <Text style={s.rowTitle}>Groceries · {groceries.length}</Text>
              <Text style={[styles.rowMeta, { flex: 1 }]} numberOfLines={1}>
                {groceries.length
                  ? groceries.slice(0, 2).map((i) => i.name).join(", ") + (groceries.length > 2 ? ` +${groceries.length - 2}` : "")
                  : "Nothing to buy"}
              </Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          ) : null}
        </ScrollView>

        <ErrorText>{error}</ErrorText>
        <View style={{ paddingBottom: 8 }}>
          <Composer value={ask} onChange={setAsk} onSend={sendAsk} busy={sending} />
        </View>
      </KeyboardAvoidingView>
    </Page>
  );
}

const s = StyleSheet.create({
  setup: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, backgroundColor: "#FDECE8", borderRadius: 16, borderWidth: 1, borderColor: "#F4C9BF" },
  setupTitle: { fontFamily: font.bold, fontSize: 16, color: colors.ink },
  brand: { flexDirection: "row", alignItems: "center", gap: 8 },
  brandName: { fontFamily: font.logo, fontSize: 17, color: colors.ink },
  hiRow: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 8 },
  hi: { fontFamily: font.regular, fontSize: 15, color: colors.meta },
  date: { fontFamily: font.medium, fontSize: 19, color: colors.meta },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  allLink: { fontFamily: font.semibold, fontSize: 14, color: colors.ink, textDecorationLine: "underline" },
  chatCard: { width: 168, gap: 3, padding: 12, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 14 },
  chatTitle: { fontFamily: font.bold, fontSize: 15, color: colors.ink },
  chatLast: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.line },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  rowTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  dot: { width: 8, height: 8, borderRadius: 4 },
  kidName: { fontFamily: font.semibold, fontSize: 16, color: colors.ink, textDecorationLine: "underline" },
  bringText: { color: "#8A5A00", fontFamily: font.semibold },
});
