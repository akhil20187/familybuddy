// Lists and one list share the Lists tab, so the tab bar stays on screen with Lists lit.
import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

export default function ListsLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
}
