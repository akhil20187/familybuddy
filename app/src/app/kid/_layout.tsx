// A kid's space on the family iPad (design: F-Kid): a sidebar with their photo and name, and
// Today, Timetable, Food in school, Chats and Groceries. Tapping their photo hands the iPad to someone else.
// On a narrow screen the sidebar becomes a strip along the top.
import { router, Slot, usePathname, type Href } from "expo-router";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { Avatar } from "@/lib/Avatar";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";

const PLACES: { title: string; href: Href; path: string }[] = [
  { title: "Today", href: "/kid", path: "/kid" },
  { title: "Timetable", href: "/kid/timetable", path: "/kid/timetable" },
  { title: "Food in school", href: "/kid/food", path: "/kid/food" },
  { title: "Chats", href: "/kid/chats", path: "/kid/chats" },
  { title: "Groceries", href: "/kid/groceries", path: "/kid/groceries" },
  { title: "My files", href: "/kid/files", path: "/kid/files" },
];

export default function KidLayout() {
  const { device, setDevice } = useSession();
  const { width } = useWindowDimensions();
  const path = usePathname();
  const wide = width >= 700;
  const kid = device.kid;
  if (!kid) return null;

  async function switchKid() {
    await api.leaveKid().catch(() => {});
    setDevice({ familyIpad: true, kid: null });
    router.replace("/who");
  }

  const me = (
    <Pressable accessibilityRole="button" aria-label={`${kid.name}. Tap to switch to someone else`} onPress={switchKid} style={s.me}>
      <Avatar name={kid.name} size={wide ? 36 : 30} rounded={wide ? 10 : 8} colour={kid.colour} photoKey={`person:${kid.id}`} />
      <View style={{ gap: 1 }}>
        <Text style={s.meName}>{kid.name}</Text>
        <Text style={s.switch}>Switch</Text>
      </View>
    </Pressable>
  );

  const places = PLACES.map((p) => {
    const on = p.path === "/kid" ? path === "/kid" : path.startsWith(p.path);
    return (
      <Pressable key={p.title} accessibilityRole="link" aria-current={on ? "page" : undefined} onPress={() => router.replace(p.href)} style={[wide ? s.place : s.tab, on && s.placeOn]}>
        <Text style={[s.placeText, on && s.placeTextOn]}>{p.title}</Text>
      </Pressable>
    );
  });

  return (
    <SafeAreaView style={[s.page, { flexDirection: wide ? "row" : "column" }]} edges={["top", "bottom"]}>
      {wide ? (
        <View style={s.side}>
          {me}
          <View style={{ gap: 4, paddingTop: 28 }}>{places}</View>
        </View>
      ) : (
        <View style={s.top}>
          {me}
          <View style={s.tabs}>{places}</View>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Slot />
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.cream },
  side: { width: 240, backgroundColor: "#F1EEE6", paddingHorizontal: 20, paddingTop: 36 },
  top: { backgroundColor: "#F1EEE6", paddingHorizontal: 16, paddingTop: 10, gap: 8 },
  tabs: { flexDirection: "row", gap: 4, paddingBottom: 8 },
  me: { flexDirection: "row", alignItems: "center", gap: 10 },
  meName: { fontFamily: font.bold, fontSize: 17, color: colors.ink },
  switch: { fontFamily: font.regular, fontSize: 12, color: colors.meta },
  place: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12 },
  tab: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  placeOn: { backgroundColor: colors.paper },
  placeText: { fontFamily: font.regular, fontSize: 17, color: colors.ink },
  placeTextOn: { fontFamily: font.semibold },
});
