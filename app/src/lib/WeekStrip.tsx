// The week strip used on the Day and child pages: "‹ 16 – 22 Nov · This week · 30 Nov – 6 Dec ›"
// above Mon–Sun. Tap a day to pick it; the arrows and "This week" move between weeks.
import { Pressable, StyleSheet, Text, View } from "react-native";
import { addDays, fromIso, today, weekLabel } from "./dates";
import { colors, font } from "./theme";

const NAMES = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

export function WeekStrip({
  monday,
  selected,
  onSelect,
  onWeek,
  dots,
  quiet,
}: {
  /** The Monday of the week shown. */
  monday: string;
  selected: string;
  onSelect: (day: string) => void;
  /** Move to the week starting on this Monday. */
  onWeek: (monday: string) => void;
  /** Days with something on, shown with a small red dot. */
  dots?: Set<string>;
  /** Days shown greyed, e.g. no school. */
  quiet?: (day: string) => boolean;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const thisMonday = addDays(today(), -((fromIso(today()).getDay() + 6) % 7));
  const isThisWeek = monday === thisMonday;
  return (
    <View style={{ gap: 6 }}>
      <View style={s.bar}>
        <Pressable accessibilityRole="button" aria-label="Previous week" onPress={() => { onWeek(addDays(monday, -7)); onSelect(addDays(selected, -7)); }} hitSlop={8}>
          <Text style={s.link}>‹ {weekLabel(addDays(monday, -7))}</Text>
        </Pressable>
        {isThisWeek ? (
          <Text style={s.current}>This week</Text>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => { onWeek(thisMonday); onSelect(today()); }} hitSlop={8}>
            <Text style={s.link}>This week</Text>
          </Pressable>
        )}
        <Pressable accessibilityRole="button" aria-label="Next week" onPress={() => { onWeek(addDays(monday, 7)); onSelect(addDays(selected, 7)); }} hitSlop={8}>
          <Text style={s.link}>{weekLabel(addDays(monday, 7))} ›</Text>
        </Pressable>
      </View>
      <View style={s.row}>
        {days.map((d, i) => {
          const on = d === selected;
          const isToday = d === today();
          const grey = quiet?.(d);
          return (
            <Pressable key={d} accessibilityRole="button" aria-pressed={on} aria-label={fromIso(d).toDateString()} onPress={() => onSelect(d)} style={s.day}>
              <Text style={s.name}>{NAMES[i]}</Text>
              <View style={[s.num, on && s.numOn]}>
                <Text style={[s.numText, grey && !on && { color: colors.faint }, on && { color: colors.paper }, isToday && !on && s.today]}>
                  {fromIso(d).getDate()}
                </Text>
              </View>
              <View style={[s.dot, { backgroundColor: dots?.has(d) ? colors.red : "transparent" }]} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  link: { fontFamily: font.semibold, fontSize: 14, color: colors.redText },
  current: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  row: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: 6 },
  day: { flex: 1, alignItems: "center", gap: 3 },
  name: { fontFamily: font.semibold, fontSize: 11, color: colors.soft },
  num: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  numOn: { backgroundColor: colors.ink },
  numText: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  today: { textDecorationLine: "underline" },
  dot: { width: 5, height: 5, borderRadius: 3 },
});
