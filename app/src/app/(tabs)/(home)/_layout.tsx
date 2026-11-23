// The Today tab: Today, plus Food in school on top, with the tab bar kept.
import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

export const unstable_settings = { initialRouteName: "index" };

export default function HomeLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
}
