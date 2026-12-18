// Meals at home: what the family plans to eat this week, breakfast, lunch and dinner.
// Tap a day to plan or change it, ask Buddy to plan the week, or send a day's ingredients to Groceries.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type MealDay } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { addDays, fromIso, today, weekStart } from "@/lib/dates";
import { sayInChat } from "@/lib/pendingSay";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, styles } from "@/lib/ui";

const EMPTY: MealDay = { breakfast: "", lunch: "", dinner: "", note: "" };
const MEALS: { key: keyof MealDay; label: string }[] = [
  { key: "breakfast", label: "Breakfast" },
  { key: "lunch", label: "Lunch" },
  { key: "dinner", label: "Dinner" },
];

/** "23 – 29 Nov" */
function weekRange(monday: string) {
  const a = fromIso(monday), b = fromIso(addDays(monday, 6));
  const month = (d: Date) => d.toLocaleDateString(undefined, { month: "short" });
  return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${month(b)}` : `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)}`;
}

export default function Meals() {
  const thisMonday = weekStart(today());
  const [monday, setMonday] = useState(thisMonday);
  const [days, setDays] = useState<Record<string, MealDay>>({});
  const [editing, setEditing] = useState<{ date: string; day: MealDay } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setDays((await api.meals(monday, addDays(monday, 6))).days);
      setError("");
    } catch (p) {
      setError((p as Error).message);
    }
  }, [monday]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const dayName = (d: string) => fromIso(d).toLocaleDateString(undefined, { weekday: "long" });

  async function save() {
    if (!editing) return;
    setBusy(true);
    setError("");
    try {
      await api.saveMeals({ [editing.date]: editing.day });
      setEditing(null);
      load();
    } catch (p) {
      setError((p as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Start a new chat with Buddy, saying this, and open it. */
  async function askBuddy(text: string) {
    setBusy(true);
    setError("");
    try {
      const chat = await api.newChat();
      sayInChat(chat.id, text);
      setEditing(null);
      router.push({ pathname: "/chat/[id]", params: { id: String(chat.id) } });
    } catch (p) {
      setError((p as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const ingredientsFor = (date: string, day: MealDay) => {
    const what = MEALS.filter((m) => day[m.key]).map((m) => `${m.label.toLowerCase()}: ${day[m.key]}`).join(", ");
    return `Add the ingredients we need for ${dayName(date)}'s meals (${what}) to the groceries list. Leave out things most kitchens already have, like salt and oil.`;
  };

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
        <BackLink label="Today" fallback="/" />
        <Text style={styles.title}>Meals at home</Text>

        <View style={s.weekBar}>
          <Pressable accessibilityRole="button" aria-label="Previous week" onPress={() => setMonday(addDays(monday, -7))} style={s.arrow}>
            <Text style={s.arrowText}>‹</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setMonday(thisMonday)} style={{ flex: 1, alignItems: "center" }}>
            <Text style={s.weekText}>
              {monday === thisMonday ? "This week" : monday === addDays(thisMonday, 7) ? "Next week" : monday === addDays(thisMonday, -7) ? "Last week" : "Week"} · {weekRange(monday)}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" aria-label="Next week" onPress={() => setMonday(addDays(monday, 7))} style={s.arrow}>
            <Text style={s.arrowText}>›</Text>
          </Pressable>
        </View>
        <ErrorText>{error}</ErrorText>

        <View>
          {week.map((d) => {
            const day = days[d];
            return (
              <Pressable key={d} accessibilityRole="button" aria-label={`Plan meals on ${dayName(d)}`} onPress={() => setEditing({ date: d, day: { ...EMPTY, ...day } })} style={s.day}>
                <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                  <Text style={s.dayName}>{fromIso(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}</Text>
                  {d === today() ? <Text style={s.tag}>Today</Text> : null}
                  {day?.note ? <Text style={[s.tag, { marginLeft: "auto", color: colors.meta }]}>{day.note}</Text> : null}
                </View>
                {day ? (
                  MEALS.filter((m) => day[m.key]).map((m) => (
                    <View key={m.key} style={s.meal}>
                      <Text style={s.mealLabel}>{m.label}</Text>
                      <Text style={s.mealText}>{day[m.key]}</Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.rowMeta}>Nothing planned · tap to plan</Text>
                )}
              </Pressable>
            );
          })}
        </View>

        <Button
          title="Ask Buddy to plan the week"
          kind="outline"
          busy={busy && !editing}
          onPress={() =>
            askBuddy(
              `Help me plan our meals at home for the week of ${weekRange(monday)} (Monday ${monday} to Sunday ${addDays(monday, 6)}). ` +
                "Suggest breakfast, lunch and dinner for each day, then save the plan once I agree.",
            )
          }
        />
        <Text style={[styles.rowMeta, { textAlign: "center" }]}>Or just tell Buddy in any chat: "Wednesday dinner is pasta".</Text>
      </ScrollView>

      <Modal visible={Boolean(editing)} transparent animationType="slide" onRequestClose={() => setEditing(null)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setEditing(null)} style={s.scrim} />
        {editing ? (
          <ScrollView style={s.sheet} contentContainerStyle={{ gap: 12, padding: 20, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
            <Text style={s.sheetTitle}>{fromIso(editing.date).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}</Text>
            {[...MEALS, { key: "note" as const, label: "Note (optional)" }].map((m) => (
              <View key={m.key} style={{ gap: 4 }}>
                <Text style={styles.label}>{m.label}</Text>
                <TextInput
                  value={editing.day[m.key]}
                  onChangeText={(v) => setEditing({ ...editing, day: { ...editing.day, [m.key]: v } })}
                  style={s.input}
                  placeholder={m.key === "dinner" ? "Dal chawal" : m.key === "note" ? "Guests coming" : ""}
                  placeholderTextColor={colors.faint}
                  aria-label={m.label}
                />
              </View>
            ))}
            <ErrorText>{error}</ErrorText>
            <Button title="Save" onPress={save} busy={busy} />
            {MEALS.some((m) => editing.day[m.key]) ? (
              <Button title="Add ingredients to Groceries" kind="outline" onPress={() => askBuddy(ingredientsFor(editing.date, editing.day))} />
            ) : null}
            <Button title="Clear this day" kind="quiet" onPress={() => setEditing({ ...editing, day: { ...EMPTY } })} />
          </ScrollView>
        ) : null}
      </Modal>
    </Page>
  );
}

const s = StyleSheet.create({
  weekBar: { flexDirection: "row", alignItems: "center", gap: 10 },
  arrow: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  arrowText: { fontFamily: font.semibold, fontSize: 22, color: colors.ink },
  weekText: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  day: { gap: 4, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  dayName: { fontFamily: font.bold, fontSize: 16, color: colors.ink },
  tag: { fontFamily: font.semibold, fontSize: 12, color: colors.redText },
  meal: { flexDirection: "row", gap: 12 },
  mealLabel: { width: 76, fontFamily: font.regular, fontSize: 14, color: colors.meta },
  mealText: { flex: 1, fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  scrim: { flex: 1, backgroundColor: "rgba(26,26,26,0.35)" },
  sheet: { maxHeight: "85%", backgroundColor: colors.cream, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetTitle: { fontFamily: font.display, fontSize: 22, color: colors.ink },
  input: { fontFamily: font.regular, fontSize: 16, color: colors.ink, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
});
