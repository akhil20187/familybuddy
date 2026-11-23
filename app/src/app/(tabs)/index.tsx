// Your private chat with Buddy.
import { Link } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { api, ApiError, type Message } from "@/lib/api";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Page, Wordmark } from "@/lib/ui";

const CHECK_EVERY_MS = 15_000;

export default function Chat() {
  const { me, refresh } = useSession();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<FlatList<Message>>(null);

  const load = useCallback(async () => {
    try {
      setMessages(await api.messages());
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) refresh();
    }
  }, [refresh]);

  // Load the chat, then check now and then for reminders Buddy sends by itself.
  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!thinking) load();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [load, thinking]);

  async function send() {
    const text = draft.trim();
    if (!text || thinking) return;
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
      setThinking(false);
    }
  }

  return (
    <Page>
      <View style={s.header}>
        <Wordmark size={22} />
        {me?.role === "admin" && (
          <Link href="/invites" style={s.headerLink}>
            Invites
          </Link>
        )}
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <FlatList
          ref={list}
          data={messages}
          keyExtractor={(m) => String(m.id)}
          contentContainerStyle={{ paddingVertical: 16, gap: 10, flexGrow: 1, justifyContent: "flex-end" }}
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
          renderItem={({ item }) => (
            <View style={[s.bubble, item.sender === "me" ? s.mine : s.theirs]}>
              <Text style={[s.text, item.sender === "me" && { color: colors.cream }]}>{item.text}</Text>
            </View>
          )}
          ListFooterComponent={thinking ? <Text style={s.thinking}>Buddy is thinking…</Text> : undefined}
        />
        {error ? <Text role="alert" style={s.error}>{error}</Text> : null}
        <View style={s.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Message Buddy"
            placeholderTextColor="#9C978D"
            style={s.input}
            multiline
            aria-label="Message Buddy"
            onKeyPress={(e: any) => {
              // On a keyboard, Enter sends and Shift+Enter makes a new line.
              if (Platform.OS === "web" && e.nativeEvent.key === "Enter" && !e.nativeEvent.shiftKey) {
                e.preventDefault?.();
                send();
              }
            }}
          />
          <Pressable
            accessibilityRole="button"
            aria-label="Send"
            onPress={send}
            style={[s.send, (!draft.trim() || thinking) && { opacity: 0.4 }]}
          >
            <Text style={s.sendText}>Send</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Page>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line,
  },
  headerLink: { fontFamily: font.semibold, fontSize: 16, color: colors.red },
  emptyTitle: { fontFamily: font.bold, fontSize: 24, color: colors.ink },
  emptyBody: { fontFamily: font.regular, fontSize: 16, color: colors.soft, lineHeight: 23 },
  bubble: { maxWidth: "85%", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { alignSelf: "flex-end", backgroundColor: colors.mine, borderBottomRightRadius: 6 },
  theirs: { alignSelf: "flex-start", backgroundColor: colors.buddy, borderWidth: 1, borderColor: colors.line, borderBottomLeftRadius: 6 },
  text: { fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: colors.ink },
  thinking: { fontFamily: font.regular, fontSize: 15, color: colors.soft, paddingTop: 6 },
  error: { fontFamily: font.semibold, fontSize: 14, color: colors.redDark, paddingBottom: 6 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingVertical: 10 },
  input: {
    flex: 1, fontFamily: font.regular, fontSize: 16, color: colors.ink, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, maxHeight: 140,
  },
  send: { backgroundColor: colors.red, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 11 },
  sendText: { fontFamily: font.semibold, fontSize: 16, color: colors.cream },
});
