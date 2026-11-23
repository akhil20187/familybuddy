// What Buddy remembers about the family: the notes it uses without being asked.
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { colors, font } from "@/lib/theme";
import { ErrorText, Page, styles } from "@/lib/ui";

export default function Notes() {
  const [notes, setNotes] = useState<string[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.notes().then((r) => setNotes(r.notes)).catch((p) => setError((p as Error).message));
  }, []);

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 18 }}>
        <BackLink label="Me" fallback="/me" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>What Buddy remembers</Text>
          <Text style={styles.body}>
            Lasting facts about the family that Buddy uses on its own, like who avoids sugar. To change one, tell Buddy in Chat.
          </Text>
        </View>
        <ErrorText>{error}</ErrorText>
        {notes === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {notes && notes.length === 0 ? <Text style={styles.body}>Nothing yet.</Text> : null}
        {notes && notes.length > 0 && (
          <View style={s.card}>
            {notes.map((note, i) => (
              <Text key={i} style={[s.note, i > 0 && s.divider]}>{note}</Text>
            ))}
          </View>
        )}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16 },
  note: { fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: colors.ink, paddingHorizontal: 16, paddingVertical: 13 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
});
