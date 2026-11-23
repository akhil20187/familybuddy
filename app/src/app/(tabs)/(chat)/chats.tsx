// Your chats with Buddy (design: F-Chats). Each chat keeps its own messages, and Buddy only
// sees the chat it is in, so "New chat" starts fresh. Reminders Buddy sends by itself land in
// the chat you used most recently, which then moves to the top.
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, ApiError, type ChatThread } from "@/lib/api";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { DoorwayIcon, ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

const CHECK_EVERY_MS = 15_000;

/** "6:12 pm" today, "Yesterday", "Tue" this week, otherwise "17 Nov". */
function when(iso: string) {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }).toLowerCase();
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** "Buddy: …" or "You: …" on one line, or a nudge for an empty chat. */
function preview(chat: ChatThread) {
  if (!chat.last) return "No messages yet";
  return `${chat.last.sender === "me" ? "You" : "Buddy"}: ${chat.last.text.replace(/\s+/g, " ")}`;
}

export default function Chats() {
  const { refresh } = useSession();
  const [chats, setChats] = useState<ChatThread[] | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setChats(await api.chats());
      setError("");
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) refresh();
      setError((problem as Error).message);
    }
  }, [refresh]);

  // Fresh whenever the tab is shown, and now and then while it is, for reminders Buddy sends by itself.
  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, CHECK_EVERY_MS);
      return () => clearInterval(timer);
    }, [load]),
  );

  async function startChat() {
    if (starting) return;
    setStarting(true);
    try {
      const chat = await api.newChat();
      router.push({ pathname: "/chat/[id]", params: { id: String(chat.id) } });
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setStarting(false);
    }
  }

  return (
    <Page>
      <ScrollView
        contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 20 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        <View style={s.top}>
          <Text style={styles.title}>Chats</Text>
          <Pressable accessibilityRole="button" aria-label="New chat" onPress={startChat} style={({ pressed }) => [s.add, pressed && { opacity: 0.85 }]}>
            {starting ? <ActivityIndicator color={colors.paper} /> : <Ionicons name="add" size={26} color={colors.paper} />}
          </Pressable>
        </View>
        <ErrorText>{error}</ErrorText>
        {chats === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {chats && chats.length > 0 ? (
          <View style={{ gap: 4 }}>
            <SectionHeading>Just you · only you can see these</SectionHeading>
            <View>
              {chats.map((chat) => (
                <Pressable
                  key={chat.id}
                  accessibilityRole="link"
                  aria-label={`${chat.title ?? "New chat"}. ${preview(chat)}`}
                  onPress={() => router.push({ pathname: "/chat/[id]", params: { id: String(chat.id) } })}
                  style={[styles.row, s.row]}
                >
                  <DoorwayIcon size={48} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={s.line}>
                      <Text style={s.name} numberOfLines={1}>{chat.title ?? "New chat"}</Text>
                      <Text style={s.time}>{when(chat.last?.createdAt ?? chat.activeAt)}</Text>
                    </View>
                    <Text style={s.preview} numberOfLines={1}>{preview(chat)}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
        {chats && chats.length === 0 ? (
          <Text style={styles.body}>No chats yet. Tap + to start one with Buddy.</Text>
        ) : (
          <Text style={s.tip}>Each chat is fresh: Buddy only reads the chat you're in, but it can still look back at older ones.</Text>
        )}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  add: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
  row: { paddingVertical: 12 },
  line: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  name: { flex: 1, fontFamily: font.bold, fontSize: 16, color: colors.ink },
  time: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  preview: { fontFamily: font.regular, fontSize: 14, color: colors.meta },
  tip: { fontFamily: font.regular, fontSize: 13, color: colors.meta, lineHeight: 19 },
});
