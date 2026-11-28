// One chat with Buddy (design: F-Chat for the header and bubbles, F-Ask for the composer; F-KidChats for kids).
// Buddy only sees this chat's own messages, so a new chat starts fresh. Used by grown-ups' Chats
// and by a kid's space on the family iPad.
import Ionicons from "@expo/vector-icons/Ionicons";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { api, ApiError, type Ask, type Message } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { Composer } from "@/lib/Composer";
import { FileCard } from "@/lib/FileCard";
import { RichText } from "@/lib/RichText";
import { takeSaid } from "@/lib/pendingSay";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { DoorwayIcon } from "@/lib/ui";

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

const ANSWERED: Record<string, string> = {
  yes: "You said Yes.",
  always: "You said Always allow. Buddy won't ask again for this.",
  no: "You said No. Nothing was done.",
  late: "Answered too late. Nothing was done.",
  code: "You sent the code. Buddy never saw it.",
  closed: "This question is closed.",
};
const BUTTON: Record<string, string> = { yes: "Yes", always: "Always allow", no: "No" };

/** Yes / Always allow / No under a question (or a code box), or what was answered. */
function QuestionButtons({ ask, busy, onAnswer }: {
  ask: Ask;
  busy: boolean;
  onAnswer: (choice: "yes" | "always" | "no" | "code", code?: string) => void;
}) {
  const [code, setCode] = useState("");
  if (ask.state !== "open") return <Text style={s.answered}>{ANSWERED[ask.state] ?? ANSWERED.closed}</Text>;
  if (ask.choices.includes("code")) {
    // The code goes straight to the website through Buddy's browser; the AI never sees it.
    const ready = /^[A-Za-z0-9-]{3,12}$/.test(code.trim());
    return (
      <View style={s.choices}>
        <TextInput
          value={code}
          onChangeText={setCode}
          placeholder="Code"
          placeholderTextColor={colors.faint}
          style={s.codeBox}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          autoCapitalize="none"
          maxLength={12}
          aria-label="One-time code"
          onSubmitEditing={() => ready && onAnswer("code", code.trim())}
        />
        <Pressable
          accessibilityRole="button"
          disabled={busy || !ready}
          onPress={() => onAnswer("code", code.trim())}
          style={[s.choice, s.choiceYes, (busy || !ready) && { opacity: 0.5 }]}
        >
          <Text style={[s.choiceText, { color: colors.paper }]}>{busy ? "Sending…" : "Send code"}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => onAnswer("no")} style={[s.choice, s.choiceNo]}>
          <Text style={s.choiceText}>Cancel</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={s.choices}>
      {ask.choices.map((c) => (
        <Pressable
          key={c}
          accessibilityRole="button"
          disabled={busy}
          onPress={() => onAnswer(c)}
          style={({ pressed }) => [s.choice, c === "yes" && s.choiceYes, c === "no" && s.choiceNo, (pressed || busy) && { opacity: 0.6 }]}
        >
          <Text style={[s.choiceText, c === "yes" && { color: colors.paper }]}>{BUTTON[c]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function ChatView({ chat, kid }: {
  chat: number;
  /** A kid on the family iPad: their colour for their bubbles, no grown-up upload menu. */
  kid?: { name: string; colour: string };
}) {
  const { me, refresh } = useSession();
  const [title, setTitle] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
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
      const fresh = await api.messages(chat);
      // Ignore an answer that a newer load or a send has overtaken.
      if (mine === loadNumber.current && !sending.current) setMessages(fresh);
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) refresh();
      if (problem instanceof ApiError && problem.status === 404) setMissing(true);
    }
  }, [refresh, chat]);

  const loadTitle = useCallback(() => {
    api.chat(chat).then((c) => setTitle(c.title), () => {});
  }, [chat]);
  useEffect(loadTitle, [loadTitle]);

  // Load the chat, then check now and then for reminders Buddy sends by itself.
  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!sending.current) load();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);

  // Opened from Today's "Add or ask…" box: send what was typed there, once.
  useEffect(() => {
    const text = takeSaid(chat);
    if (text) send(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat]);

  // A tap on one of Buddy's question buttons: only the person asked can, once.
  const [answering, setAnswering] = useState<number | null>(null);
  async function answer(question: Message, choice: "yes" | "always" | "no" | "code", code?: string) {
    if (answering) return;
    setAnswering(question.id);
    setError("");
    sending.current = true;
    loadNumber.current++;
    try {
      const { state, reply } = await api.answerQuestion(chat, question.id, choice, code);
      setMessages((m) => [
        ...m.map((x) => (x.id === question.id && x.ask ? { ...x, ask: { ...x.ask, state } } : x)),
        ...(reply && !m.some((x) => x.id === reply.id) ? [reply] : []),
      ]);
    } catch (problem) {
      setError((problem as Error).message);
      load();
    } finally {
      sending.current = false;
      setAnswering(null);
    }
    // Buddy may have sent more after the answer (a file, another question): show it now.
    load();
  }

  async function send(given?: string, file?: File) {
    const text = (given ?? draft).trim();
    if ((!text && !file) || sending.current) return;
    sending.current = true;
    loadNumber.current++;
    setDraft("");
    setError("");
    const pending: Message = {
      id: -Date.now(), sender: "me", text, createdAt: new Date().toISOString(),
      ...(file ? { file: { name: file.name, mime: file.type, size: file.size, url: "" } } : {}),
    };
    setMessages((m) => [...m, pending]);
    setThinking(true);
    try {
      const { mine, reply } = file ? await api.sendFile(chat, file, file.name, text) : await api.send(chat, text);
      setMessages((m) => [...m.filter((x) => x.id !== pending.id), mine, ...(reply ? [reply] : [])]);
      // A new chat is named after its first message.
      if (!title) loadTitle();
    } catch (problem) {
      const err = problem as ApiError;
      setError(err.message);
      if (err.body?.mine) setMessages((m) => m.map((x) => (x.id === pending.id ? err.body.mine : x)));
      else {
        setMessages((m) => m.filter((x) => x.id !== pending.id));
        setDraft(text);
        // (A file that didn't send isn't kept here; the message above says why. Pick it again to retry.)
      }
    } finally {
      sending.current = false;
      setThinking(false);
    }
    // A Yes / No question or a file Buddy sent while answering comes with the chat, not the reply.
    load();
  }

  const ready = draft.trim() && !thinking;

  return (
    <View style={{ flex: 1 }}>
      <View style={s.header}>
        {kid ? null : <BackLink label="Chats" fallback="/chats" />}
        <DoorwayIcon size={38} />
        <View style={{ gap: 1, flex: 1 }}>
          <Text style={s.headerTitle} numberOfLines={1}>{title ?? "New chat"}</Text>
          <Text style={s.headerSub}>{kid ? "You and Buddy" : "Private · only you see this"}</Text>
        </View>
      </View>
      {missing ? <Text role="alert" style={[s.error, { paddingTop: 16 }]}>This chat isn't here any more. Go back to your chats.</Text> : null}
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
              <Text style={s.emptyTitle}>Hi {kid?.name ?? me?.name ?? "there"} 👋</Text>
              <Text style={s.emptyBody}>
                {kid
                  ? "Ask Buddy anything: when your project is due, what's on tomorrow, or tell it what ran out at home."
                  : "This is a fresh chat with Buddy, private to you. Ask it to add things to a list, remind you about something, or what's on the groceries list."}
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
                  <View style={[s.bubble, s.mine, kid && { backgroundColor: kid.colour || colors.mine }, { gap: 8 }]}>
                    {item.text ? <Text style={[s.text, { color: colors.paper }]}>{item.text}</Text> : null}
                    {item.file ? <FileCard file={item.file} onDark /> : null}
                  </View>
                ) : (
                  <BuddyBubble>
                    {item.text ? <RichText text={item.text} style={s.text} /> : null}
                    {item.file ? <View style={item.text ? { marginTop: 8 } : null}><FileCard file={item.file} /></View> : null}
                    {item.ask ? <QuestionButtons ask={item.ask} busy={answering === item.id} onAnswer={(choice, code) => answer(item, choice, code)} /> : null}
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
          <Composer value={draft} onChange={setDraft} onSend={() => send()} placeholder={kid ? "Ask Buddy…" : "Message Buddy"} busy={thinking} multiline attach={!kid} onFile={(file) => send(draft, file)} />
        </View>
      </KeyboardAvoidingView>
    </View>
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
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 10 },
  choice: { borderRadius: 10, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: colors.fill },
  choiceYes: { backgroundColor: colors.red },
  choiceNo: { backgroundColor: colors.fill },
  choiceText: { fontFamily: font.bold, fontSize: 15, color: colors.ink },
  codeBox: {
    minWidth: 120, flexGrow: 1, fontFamily: font.semibold, fontSize: 18, letterSpacing: 2, color: colors.ink,
    backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8,
  },
  answered: { fontFamily: font.semibold, fontSize: 13, color: colors.meta, paddingTop: 8 },
  composerBar: { paddingVertical: 10 },
  composer: {
    flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 18, paddingLeft: 14, paddingRight: 6, paddingVertical: 6,
  },
  input: { flex: 1, fontFamily: font.regular, fontSize: 16, color: colors.ink, paddingVertical: 8, maxHeight: 140 },
  send: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
});
