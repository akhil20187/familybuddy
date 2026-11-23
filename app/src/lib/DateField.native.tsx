// Phone-app version: typed for now ("2026-11-28", "17:30"). When the real app ships, swap in
// the iOS/Android date wheels here; the screens that use DateField don't change.
import { View } from "react-native";
import { Field } from "./ui";

export function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ flex: 1 }}>
      <Field label={label} value={value} onChangeText={onChange} placeholder="2026-11-28" keyboardType="numbers-and-punctuation" />
    </View>
  );
}

export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ flex: 1 }}>
      <Field label={label} value={value} onChangeText={onChange} placeholder="17:30" keyboardType="numbers-and-punctuation" />
    </View>
  );
}
