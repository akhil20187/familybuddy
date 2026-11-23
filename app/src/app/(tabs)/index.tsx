// Your private chat with Buddy (design: F-Ask for the header and composer, F-Chat for bubbles).
import Ionicons from "@expo/vector-icons/Ionicons";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { api, ApiError, type Message } from "@/lib/api";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { DoorwayIcon, Page } from "@/lib/ui";

const CHECK_EVERY_MS = 15_000;

/** "Today", "Yesterday", or "Mon 17 Nov". */
function dayLabel(iso: string) {
  const day = new Date(iso);
  const today = new Date();
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((start(today) - start(day)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return day.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

function BuddyBubble({ children }: { children: React.ReactNode }) {
  return (
    <View style={{ alignSelf: "flex-start", maxWidth: "86%", gap: 2 }}>
      <Text style={s.buddyName}>Buddy</Text>
      <View style={[s.bubble, s.theirs]}>{children}</View>
    </View>
  );
}

export default function Chat() {
  const { me, refresh } = useSession();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<FlatList<Message>>(null);
  // While a message is on its way, the regular check waits, so it can't undo what's on screen.
  const sending = useRef(false);
  const loadNumber = useRef(0);

  const load = useCallback(async () => {
    const mine = ++loadNumber.current;
    try {
      const fresh = await api.messages();
      // Ignore an answer that a newer load or a send has overtaken.
      if (mine === loadNumber.current && !sending.current) setMessages(fresh);
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) refresh();
    }
  }, [refresh]);

  // Load the chat, then check now and then for reminders Buddy sends by itself.
  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!sending.current) load();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function send() {
    const text = draft.trim();
    if (!text || sending.current) return;
    sending.current = true;
    loadNumber.current++;
    setDraft("");
    setError("");
    const pending: Message = { id: -Date.now(), sender: "me", text, createdAt: new Date().toISOString() };
    setMessages((m) => [...m, pending]);
    setThinking(true);
    try {
      const { mine, reply } = await api.send(text);
      setMessages((m) => [...m.filter((x) => x.id !== pending.id), mine, ...(reply ? [reply] : [])]);
    } catch (problem) {
      const err = problem as ApiError;
      setError(err.message);
      if (err.body?.mine) setMessages((m) => m.map((x) => (x.id === pending.id ? err.body.mine : x)));
      else {
        setMessages((m) => m.filter((x) => x.id !== pending.id));
        setDraft(text);
      }
    } finally {
      sending.current = false;
      setThinking(false);
    }
  }

  const ready = draft.trim() && !thinking;

  return (
    <Page>
      <View style={s.header}>
        <DoorwayIcon size={38} />
        <View style={{ gap: 1 }}>
          <Text style={s.headerTitle}>Me and Buddy</Text>
          <Text style={s.headerSub}>Private · only you see this</Text>
        </View>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <FlatList
          ref={list}
          style={{ flex: 1 }}
          data={messages}
          keyExtractor={(m) => String(m.id)}
          contentContainerStyle={{ paddingVertical: 16, gap: 8, flexGrow: 1, justifyContent: "flex-end" }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={
            <View style={{ gap: 6, paddingBottom: 24 }}>
              <Text style={s.emptyTitle}>Hi {me?.name ?? "there"} 👋</Text>
              <Text style={s.emptyBody}>
                This is your private chat with Buddy. Ask it to add things to a list, remind you about something, or
                what's on the groceries list.
              </Text>
            </View>
          }
          renderItem={({ item, index }) => {
            const previous = messages[index - 1];
            const newDay = !previous || dayLabel(previous.createdAt) !== dayLabel(item.createdAt);
            return (
              <View style={{ gap: 8 }}>
                {newDay ? <Text style={s.day}>{dayLabel(item.createdAt)}</Text> : null}
                {item.sender === "me" ? (
                  <View style={[s.bubble, s.mine]}>
                    <Text style={[s.text, { color: colors.paper }]}>{item.text}</Text>
                  </View>
                ) : (
                  <BuddyBubble>
                    <Text style={s.text}>{item.text}</Text>
                  </BuddyBubble>
                )}
              </View>
            );
          }}
          ListFooterComponent={
            thinking ? (
              <View style={{ paddingTop: 8 }}>
                <BuddyBubble>
                  <Text style={[s.text, { color: colors.meta }]}>Thinking…</Text>
                </BuddyBubble>
              </View>
            ) : undefined
          }
        />
        {error ? <Text role="alert" style={s.error}>{error}</Text> : null}
        <View style={s.composerBar}>
          <View style={s.composer}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Message Buddy"
              placeholderTextColor={colors.faint}
              style={s.input}
              multiline
              numberOfLines={1}
              aria-label="Message Buddy"
              onKeyPress={(e: any) => {
                // On a keyboard, Enter sends and Shift+Enter makes a new line.
                if (Platform.OS === "web" && e.nativeEvent.key === "Enter" && !e.nativeEvent.shiftKey) {
                  e.preventDefault?.();
                  send();
                }
              }}
            />
            <Pressable accessibilityRole="button" aria-label="Send" onPress={send} style={[s.send, !ready && { opacity: 0.4 }]}>
              <Ionicons name="arrow-up" size={20} color={colors.paper} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Page>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: colors.line,
  },
  headerTitle: { fontFamily: font.bold, fontSize: 17, color: colors.ink },
  headerSub: { fontFamily: font.regular, fontSize: 12, color: colors.meta },
  emptyTitle: { fontFamily: font.heavy, fontSize: 24, color: colors.ink },
  emptyBody: { fontFamily: font.regular, fontSize: 16, color: colors.meta, lineHeight: 23 },
  day: { alignSelf: "center", fontFamily: font.semibold, fontSize: 12, color: colors.meta, paddingVertical: 4 },
  bubble: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9 },
  mine: { alignSelf: "flex-end", maxWidth: "78%", backgroundColor: colors.mine, borderBottomRightRadius: 4 },
  theirs: { backgroundColor: colors.buddy, borderWidth: 1, borderColor: colors.line, borderBottomLeftRadius: 4 },
  buddyName: { fontFamily: font.semibold, fontSize: 12, color: colors.redText, marginLeft: 4 },
  text: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: colors.ink },
  error: { fontFamily: font.semibold, fontSize: 14, color: colors.redDark, paddingBottom: 6 },
  composerBar: { paddingVertical: 10 },
  composer: {
    flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 18, paddingLeft: 14, paddingRight: 6, paddingVertical: 6,
  },
  input: { flex: 1, fontFamily: font.regular, fontSize: 16, color: colors.ink, paddingVertical: 8, maxHeight: 140 },
  send: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
});
