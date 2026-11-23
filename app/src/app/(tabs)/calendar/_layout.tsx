// The Calendar tab: the month view, plus add/edit and upload screens on top, with the tab bar kept.
import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

// Month always sits underneath, even when a screen here is opened from another tab or a link.
export const unstable_settings = { initialRouteName: "index" };

export default function CalendarLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
}
