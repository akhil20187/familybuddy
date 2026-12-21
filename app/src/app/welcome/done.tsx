// The end of the first-run setup: a few things to try, and a button straight into a chat.
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, ApiError } from "@/lib/api";
import { sayInChat } from "@/lib/pendingSay";
import { colors, font } from "@/lib/theme";
import { BuddyIcon, Button, Page, Problem, styles } from "@/lib/ui";

const TRY = [
  "Add milk and eggs to the shopping list",
  "Remind me to pay the electricity bill on Friday",
  "What can you help our family with?",
];

export default function SetupDone() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start(text?: string) {
    setBusy(true);
    setError("");
    try {
      const chat = await api.newChat();
      if (text) sayInChat(chat.id, text);
      router.replace({ pathname: "/chat/[id]", params: { id: String(chat.id) } });
    } catch (problem) {
      setError(problem instanceof ApiError && problem.status === 0 ? "Check your internet and try again." : (problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 40, gap: 26 }}>
        <BuddyIcon size={84} />
        <View style={{ gap: 8 }}>
          <Text style={styles.title}>You're all set</Text>
          <Text style={styles.body}>Talk to Buddy like you'd text a friend. Try one of these:</Text>
        </View>
        <View style={{ gap: 10 }}>
          {TRY.map((t) => (
            <Pressable key={t} accessibilityRole="button" onPress={() => start(t)} style={s.try}>
              <Text style={s.tryText}>“{t}”</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          ))}
        </View>
        {error ? <Problem title="Couldn't start a chat" action={{ title: "Try again", onPress: () => start() }}>{error}</Problem> : null}
        <View style={{ gap: 4 }}>
          <Button title="Say hi to Buddy" onPress={() => start()} busy={busy} />
          <Button title="Go to Today" kind="quiet" onPress={() => router.replace("/")} />
        </View>
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  try: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14 },
  tryText: { flex: 1, fontFamily: font.medium, fontSize: 16, color: colors.ink },
});
