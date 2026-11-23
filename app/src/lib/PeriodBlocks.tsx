// A day's school periods as coloured blocks (design: F-Timetable): subjects blue, meals orange,
// everything else grey. Time once on the left, 12-hour; tap a block to change it.
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Period } from "./api";
import { niceTime } from "./dates";
import { colors, font } from "./theme";

export const BLOCK = {
  subject: { bg: "#E6EEF8", bar: "#2F6DB5" },
  food: { bg: "#FBE9D6", bar: "#C2701E" },
  other: { bg: "#EFEBE2", bar: "#8C887E" },
};

/** "8:50" (no am/pm on the left, like the design). */
const shortTime = (t: string) => niceTime(t).replace(/ (am|pm)$/, "");

export function PeriodBlocks({ periods, onPress, compact }: { periods: Period[]; onPress?: (index: number) => void; compact?: boolean }) {
  return (
    <View style={{ gap: 3 }}>
      {periods.map((p, i) => {
        const details = [p.end ? `${niceTime(p.start)} – ${niceTime(p.end)}` : "", p.detail, p.bring ? `bring ${p.bring}` : ""].filter(Boolean);
        const block = (
          <View style={[s.block, { backgroundColor: BLOCK[p.kind].bg, borderLeftColor: BLOCK[p.kind].bar }, compact && { paddingVertical: 4 }]}>
            <Text style={[s.name, compact && { fontSize: 14 }]}>{p.name}</Text>
            {!compact && details.length ? <Text style={s.detail}>{details.join(" · ")}</Text> : null}
            {compact && (p.detail || p.bring) ? <Text style={s.detail}>{[p.detail, p.bring ? `bring ${p.bring}` : ""].filter(Boolean).join(" · ")}</Text> : null}
          </View>
        );
        return (
          <View key={i} style={s.row}>
            <Text style={s.time}>{shortTime(p.start)}</Text>
            {onPress ? (
              <Pressable accessibilityRole="button" aria-label={`Change ${p.name}`} onPress={() => onPress(i)} style={{ flex: 1 }}>
                {block}
              </Pressable>
            ) : (
              <View style={{ flex: 1 }}>{block}</View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 8, alignItems: "stretch" },
  time: { width: 40, textAlign: "right", fontFamily: font.medium, fontSize: 12, color: colors.soft, paddingTop: 6 },
  block: { borderLeftWidth: 3, borderRadius: 6, paddingVertical: 5, paddingHorizontal: 10, gap: 1 },
  name: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  detail: { fontFamily: font.regular, fontSize: 12, color: "#4E4A43" },
});
