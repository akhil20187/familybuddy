// Admin only: Backup. Download everything the family has on this server in one file. At the very
// bottom, quietly: "Erase everything…" while the family is using it, or "Import from a backup…"
// on an empty Family Buddy (a new server, or this one after erasing). See server/src/backup.ts.
import { Redirect, router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, styles } from "@/lib/ui";

export default function Backup() {
  const { me } = useSession();
  const [status, setStatus] = useState<{ empty: boolean | null; lastDownloaded: string | null } | null>(null);
  const [error, setError] = useState("");

  useFocusEffect(
    useCallback(() => {
      api
        .backupStatus()
        .then((s) => {
          setStatus(s);
          setError("");
        })
        .catch((problem) => {
          // Buddy may be down: downloading still says so when tapped; the quiet link waits.
          setStatus({ empty: null, lastDownloaded: problem?.body?.lastDownloaded ?? null });
          setError(problem.message);
        });
    }, []),
  );

  if (me && me.role !== "admin") return <Redirect href="/me" />;

  function download() {
    setError("");
    const url = api.backupUrl();
    if (Platform.OS !== "web") return void Linking.openURL(url);
    // A link that downloads, so the app stays open while the file saves.
    const a = document.createElement("a");
    a.href = url;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const empty = status?.empty === true;
  return (
    <Page>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: 20, paddingBottom: 28, gap: 16 }}>
        <BackLink label="Me" fallback="/me" />
        <Text style={styles.title}>Backup</Text>
        <Text style={styles.body}>
          Everything your family has on this server, in one file: accounts, chats, photos, papers, and Buddy's lists, notes,
          reminders and calendar.
        </Text>
        {!empty ? (
          <View style={s.note}>
            <Text style={s.noteText}>🔒 Keep this file private: anyone who has it can read your family's chats and papers.</Text>
          </View>
        ) : null}
        <View style={empty ? { opacity: 0.4 } : null} pointerEvents={empty ? "none" : "auto"}>
          <Button title="Download everything" onPress={download} />
        </View>
        <Text style={styles.rowMeta}>
          {empty
            ? "Nothing to download yet: this Family Buddy is empty."
            : status?.lastDownloaded
              ? `Last downloaded ${ago(status.lastDownloaded)}.`
              : status
                ? "Not downloaded yet."
                : ""}
        </Text>
        <ErrorText>{error}</ErrorText>

        <View style={{ flex: 1 }} />
        {status && status.empty !== null ? (
          <View style={s.quietRow}>
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push(empty ? "/backup-import" : "/backup-erase")}
              hitSlop={8}
            >
              <Text style={s.quietLink}>{empty ? "Import from a backup…" : "Erase everything…"}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </Page>
  );
}

/** "today", "yesterday", "12 days ago"… */
function ago(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 60) return `${days} days ago`;
  return `on ${new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" })}`;
}

const s = StyleSheet.create({
  note: { backgroundColor: "#E3F1E8", borderRadius: 12, padding: 12 },
  noteText: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: "#1F3D2A" },
  quietRow: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 14, alignItems: "center" },
  quietLink: { fontFamily: font.regular, fontSize: 14, color: colors.faint, textDecorationLine: "underline" },
});
