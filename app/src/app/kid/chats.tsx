// A kid's chats with Buddy (design: F-KidChats): their chats on the left, the open one on the
// right. On a narrow screen, the list and the chat take turns.
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { api, type ChatThread } from "@/lib/api";
import { ChatView } from "@/lib/ChatView";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { ErrorText } from "@/lib/ui";

export default function KidChats() {
  const { device } = useSession();
  const kid = device.kid!;
  const { open } = useLocalSearchParams<{ open?: string }>();
  const { width } = useWindowDimensions();
  const twoPanes = width >= 900;
  const [chats, setChats] = useState<ChatThread[] | null>(null);
  const [current, setCurrent] = useState<number | null>(open ? Number(open) : null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const all = await api.chats();
      setChats(all);
      setError("");
      // On the iPad, the newest chat is open to start with.
      setCurrent((c) => c ?? (twoPanes && all[0] ? all[0].id : null));
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [twoPanes]);
  // Fresh when shown, and now and then while open, so a chat's name and newest message keep up.
  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, 8_000);
      return () => clearInterval(timer);
    }, [load]),
  );
  useEffect(() => {
    if (open) setCurrent(Number(open));
  }, [open]);

  async function startChat() {
    try {
      const chat = await api.newChat();
      setCurrent(chat.id);
      load();
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  const choose = (id: number) => {
    setCurrent(id);
    router.setParams({ open: String(id) });
  };

  const list = (
    <View style={[s.list, twoPanes && s.listPane]}>
      <View style={s.listHead}>
        <Text style={s.title}>Chats</Text>
        <Pressable accessibilityRole="button" onPress={startChat} style={s.newChat}>
          <Text style={s.newChatText}>+ New chat</Text>
        </Pressable>
      </View>
      <ErrorText>{error}</ErrorText>
      <ScrollView>
        {(chats ?? []).map((c) => {
          const on = c.id === current;
          return (
            <Pressable key={c.id} accessibilityRole="button" aria-current={on ? "page" : undefined} onPress={() => choose(c.id)} style={[s.row, on && s.rowOn]}>
              <Text style={s.rowTitle} numberOfLines={1}>{c.title || "New chat"}</Text>
              <Text style={s.rowLast} numberOfLines={1}>
                {c.last ? `${c.last.sender === "me" ? "You" : "Buddy"}: ${c.last.text.replace(/\s+/g, " ")}` : "You and Buddy"}
              </Text>
            </Pressable>
          );
        })}
        {chats && !chats.length ? <Text style={[s.rowLast, { padding: 20 }]}>No chats yet. Start one!</Text> : null}
      </ScrollView>
    </View>
  );

  const chat = current ? (
    <View style={{ flex: 1, paddingHorizontal: 24 }}>
      {!twoPanes ? (
        <Pressable accessibilityRole="link" onPress={() => { setCurrent(null); router.setParams({ open: undefined }); load(); }} style={{ paddingTop: 12 }}>
          <Text style={s.back}>‹ Chats</Text>
        </Pressable>
      ) : null}
      <ChatView key={current} chat={current} kid={{ name: kid.name, colour: kid.colour }} />
    </View>
  ) : twoPanes ? (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Text style={s.rowLast}>Pick a chat, or start a new one.</Text>
    </View>
  ) : null;

  if (!twoPanes) return current ? chat : list;
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      {list}
      {chat}
    </View>
  );
}

const s = StyleSheet.create({
  list: { flexGrow: 1, flexShrink: 1, paddingTop: 28 },
  // On the iPad, the list is a fixed column beside the open chat.
  listPane: { flexGrow: 0, flexShrink: 0, flexBasis: 280, width: 280, borderRightWidth: 1, borderRightColor: colors.line },
  listHead: { paddingHorizontal: 20, paddingBottom: 12, gap: 8 },
  title: { fontFamily: font.display, fontSize: 34, letterSpacing: -1, color: colors.ink },
  newChat: { alignSelf: "flex-start", backgroundColor: colors.red, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  newChatText: { fontFamily: font.bold, fontSize: 15, color: colors.paper },
  row: { paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 2 },
  rowOn: { backgroundColor: colors.paper, borderLeftWidth: 3, borderLeftColor: colors.red },
  rowTitle: { fontFamily: font.bold, fontSize: 16, color: colors.ink },
  rowLast: { fontFamily: font.regular, fontSize: 14, color: colors.meta },
  back: { fontFamily: font.medium, fontSize: 16, color: colors.redText },
});
