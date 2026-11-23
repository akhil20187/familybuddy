// The chats list and one chat share the Chats tab, so the tab bar stays on screen with Chats lit.
import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

// The chats list always sits under an open chat, even one opened from Today.
export const unstable_settings = { initialRouteName: "chats" };

export default function ChatLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
}
