import { router, type Href } from "expo-router";
import { Pressable, Text } from "react-native";
import { styles } from "./ui";

/** "‹ Back" at the top of a screen. Goes back, or to `fallback` when opened directly. */
export function BackLink({ label, fallback }: { label: string; fallback: Href }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}>
      <Text style={styles.quietText}>‹ {label}</Text>
    </Pressable>
  );
}
