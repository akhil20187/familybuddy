// The bottom tabs: Today, Calendar, Chats, Lists and Me (design: F-Parent).
import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import type { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, font } from "@/lib/theme";

type IconName = keyof typeof Ionicons.glyphMap;
// Thin line icons at 22px, as in the designs.
const icon = (name: IconName) => ({ color }: { color: ColorValue }) => (
  <Ionicons name={name} color={color as string} size={22} />
);

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  // The design's bar is about 72px: 8px above the icon and 24px below the label
  // (on a phone with a home bar, that bottom space is the home bar's own space).
  const below = Math.max(insets.bottom, 14);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // Leaving a tab puts it back on its main screen, so Lists always opens on all the lists
        // (even after opening Groceries from Today).
        popToTopOnBlur: true,
        tabBarActiveTintColor: colors.redText,
        tabBarInactiveTintColor: colors.soft,
        tabBarStyle: {
          backgroundColor: colors.paper,
          borderTopColor: colors.line,
          height: 60 + below, // 8px above, then 52px for the icon and its label
          paddingTop: 8,
          paddingBottom: below,
        },
        tabBarItemStyle: { paddingTop: 0, paddingBottom: 0, height: 52 },
        tabBarIconStyle: { height: 24 },
        tabBarLabelStyle: { fontFamily: font.semibold, fontSize: 12, lineHeight: 15, marginTop: 3 },
        sceneStyle: { backgroundColor: colors.cream },
      }}
    >
      <Tabs.Screen name="(home)" options={{ title: "Today", tabBarIcon: icon("home-outline") }} />
      <Tabs.Screen name="calendar" options={{ title: "Calendar", tabBarIcon: icon("calendar-outline") }} />
      <Tabs.Screen name="(chat)" options={{ title: "Chats", tabBarIcon: icon("chatbubble-outline") }} />
      <Tabs.Screen name="lists" options={{ title: "Lists", tabBarIcon: icon("list-outline") }} />
      <Tabs.Screen name="me" options={{ title: "Me", tabBarIcon: icon("person-outline") }} />
    </Tabs>
  );
}
