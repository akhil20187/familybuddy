// The little "Step 1 of 2" bar at the top of the first-run setup, with a way to leave it.
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, font } from "./theme";

export function SetupSteps({ step, total = 2 }: { step: number; total?: number }) {
  return (
    <View style={s.row}>
      <View style={{ gap: 8 }}>
        <Text style={s.label}>Step {step} of {total}</Text>
        <View style={s.bars}>
          {Array.from({ length: total }, (_, i) => (
            <View key={i} style={[s.bar, i < step && s.barOn]} />
          ))}
        </View>
      </View>
      <Pressable accessibilityRole="link" onPress={() => router.replace("/")} hitSlop={8}>
        <Text style={s.later}>Finish later</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  label: { fontFamily: font.semibold, fontSize: 13, color: colors.soft },
  bars: { flexDirection: "row", gap: 6 },
  bar: { width: 44, height: 5, borderRadius: 3, backgroundColor: colors.line },
  barOn: { backgroundColor: colors.red },
  later: { fontFamily: font.semibold, fontSize: 15, color: colors.redText },
});
