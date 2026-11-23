// The Calendar tab: the month view, plus add/edit and upload screens on top, with the tab bar kept.
import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

export default function CalendarLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
}
