// Web version: the browser's own date and time pickers (on iPhone Safari these are the iOS wheels).
// The phone-app version is DateField.native.tsx; the right one is picked automatically.
import { Text, View } from "react-native";
import { colors, font } from "./theme";
import { styles } from "./ui";

const box = {
  fontFamily: font.regular,
  fontSize: 16,
  color: colors.ink,
  background: colors.paper,
  border: `1px solid ${colors.line}`,
  borderRadius: 12,
  padding: "11px 12px",
  width: "100%",
  boxSizing: "border-box" as const,
};

export function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ gap: 6, flex: 1 }}>
      <Text style={styles.label}>{label}</Text>
      <input type="date" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} style={box} />
    </View>
  );
}

export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ gap: 6, flex: 1 }}>
      <Text style={styles.label}>{label}</Text>
      <input type="time" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} style={box} />
    </View>
  );
}
