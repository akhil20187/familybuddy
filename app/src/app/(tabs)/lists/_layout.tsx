// Lists and one list share the Lists tab, so the tab bar stays on screen with Lists lit.
import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

// The Lists screen always sits underneath, even when a list or Family papers is opened from elsewhere.
export const unstable_settings = { initialRouteName: "index" };

export default function ListsLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
}
