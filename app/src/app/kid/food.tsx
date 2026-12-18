// Food in school on the kids' iPad (design: F-KidFood): the week's breakfast and lunch, and
// "Do you like tomorrow's lunch?" with Yum / Not for me, which the grown-ups can see.
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { api } from "@/lib/api";
import { addDays, fromIso, today, weekStart } from "@/lib/dates";
import { nextFoodDay, SCHOOL_DAYS, useFoodWeek, weekRange } from "@/lib/food";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { ErrorText } from "@/lib/ui";

export default function KidFood() {
  const { device } = useSession();
  const kid = device.kid!;
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const thisMonday = weekStart(today());
  const [monday, setMonday] = useState(thisMonday);
  const { week, error, reload } = useFoodWeek(monday);
  // The lunch to ask about: tomorrow's, or the next school day's after today.
  const ahead = useFoodWeek(weekStart(addDays(today(), 1)));
  const [problem, setProblem] = useState("");

  const days = Array.from({ length: SCHOOL_DAYS }, (_, i) => addDays(monday, i));
  const askDay = ahead.week ? nextFoodDay(ahead.week.days, addDays(today(), 1)) : null;
  const askLunch = askDay ? ahead.week!.days[askDay].lunch : "";
  const myVote = askDay ? ahead.week?.votes[askDay]?.[kid.name] : undefined;

  async function vote(how: "yum" | "no") {
    if (!askDay) return;
    setProblem("");
    try {
      await api.voteFood(askDay, how);
      ahead.reload();
      reload();
    } catch (p) {
      setProblem((p as Error).message);
    }
  }

  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.head}>
        <View style={{ gap: 2, flexShrink: 1 }}>
          <Text style={s.title}>Food in school</Text>
          <Text style={s.meta}>{monday === thisMonday ? "This week" : monday === addDays(thisMonday, 7) ? "Next week" : "Week"} · {weekRange(monday)}</Text>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable accessibilityRole="button" aria-label="Previous week" onPress={() => setMonday(addDays(monday, -7))} style={s.arrow}>
            <Text style={s.arrowText}>‹</Text>
          </Pressable>
          <Pressable accessibilityRole="button" aria-label="Next week" onPress={() => setMonday(addDays(monday, 7))} style={s.arrow}>
            <Text style={s.arrowText}>›</Text>
          </Pressable>
        </View>
      </View>

      {askLunch ? (
        <View style={s.ask}>
          <Text style={[s.askText, { flex: 1 }]}>
            {myVote
              ? myVote === "yum"
                ? `Yum! You said you like ${askLunch}. 😋`
                : `Got it, ${askLunch} isn't for you. The grown-ups can see that.`
              : `Do you like ${askDay === addDays(today(), 1) ? "tomorrow's" : fromIso(askDay!).toLocaleDateString(undefined, { weekday: "long" }) + "'s"} lunch, ${askLunch}?`}
          </Text>
          <Pressable accessibilityRole="button" aria-pressed={myVote === "yum"} onPress={() => vote("yum")} style={[s.yum, myVote === "yum" && s.picked]}>
            <Text style={s.yumText}>Yum</Text>
          </Pressable>
          <Pressable accessibilityRole="button" aria-pressed={myVote === "no"} onPress={() => vote("no")} style={[s.no, myVote === "no" && s.picked]}>
            <Text style={s.noText}>Not for me</Text>
          </Pressable>
        </View>
      ) : null}
      <ErrorText>{error || problem}</ErrorText>

      {wide ? (
        <View style={[s.row, { borderBottomWidth: 0, paddingBottom: 0 }]}>
          <Text style={[s.colHead, { width: 150 }]} />
          <Text style={[s.colHead, { flex: 1 }]}>Breakfast</Text>
          <Text style={[s.colHead, { flex: 1 }]}>Lunch</Text>
        </View>
      ) : null}
      {days.map((d) => {
        const day = week?.days[d];
        const mine = week?.votes[d]?.[kid.name];
        return (
          <View key={d} style={[s.row, !wide && { flexDirection: "column", alignItems: "stretch", gap: 4 }]}>
            <View style={{ width: wide ? 150 : undefined, gap: 2 }}>
              <Text style={s.day}>{fromIso(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}{d === today() ? " · today" : ""}</Text>
              {day?.note ? <Text style={s.tag}>{day.note}</Text> : null}
              {mine ? <Text style={s.tag}>{mine === "yum" ? "You said Yum 😋" : "You said Not for me"}</Text> : null}
            </View>
            {day ? (
              <>
                <Text style={[s.food, { flex: 1 }]}>{!wide && day.breakfast ? "Breakfast: " : ""}{day.breakfast || "—"}</Text>
                <Text style={[s.food, { flex: 1 }]}>{!wide && day.lunch ? "Lunch: " : ""}{day.lunch || "—"}</Text>
              </>
            ) : (
              <Text style={[s.meta, { flex: 1 }]}>No menu yet</Text>
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 28, paddingTop: 32, gap: 16, maxWidth: 1000 },
  head: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 16 },
  title: { fontFamily: font.display, fontSize: 44, lineHeight: 48, letterSpacing: -1.2, color: colors.ink },
  meta: { fontFamily: font.regular, fontSize: 16, color: colors.meta },
  arrow: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  arrowText: { fontFamily: font.semibold, fontSize: 22, color: colors.ink },
  ask: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap", backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 14 },
  askText: { fontFamily: font.regular, fontSize: 16, color: colors.ink, minWidth: 200 },
  yum: { backgroundColor: "#E3F1E8", borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10 },
  yumText: { fontFamily: font.bold, fontSize: 16, color: "#1E6B3C" },
  no: { backgroundColor: colors.fill, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10 },
  noText: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  picked: { borderWidth: 2, borderColor: colors.ink },
  colHead: { fontFamily: font.semibold, fontSize: 13, color: colors.soft },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  day: { fontFamily: font.bold, fontSize: 18, color: colors.ink },
  tag: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  food: { fontFamily: font.regular, fontSize: 18, color: colors.ink },
});
