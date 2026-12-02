// Admin only: Backup. Download everything the family has on this server in one file, or put a
// backup back: here after a mistake, or on a new Family Buddy when moving (see server/src/backup.ts).
import * as DocumentPicker from "expo-document-picker";
import { Redirect } from "expo-router";
import { useState } from "react";
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { useSession } from "@/lib/session";
import { font } from "@/lib/theme";
import { Button, ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

type Picked = { name: string; size: number; file: Blob };

export default function Backup() {
  const { me, setMe } = useSession();
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ made: string; keysReadable: boolean } | null>(null);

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

  async function pick() {
    setError("");
    const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.length) return;
    const a = result.assets[0];
    const file = (a as { file?: File }).file ?? (await (await fetch(a.uri)).blob());
    setPicked({ name: a.name, size: a.size ?? file.size, file });
  }

  async function restore() {
    if (!picked) return;
    setBusy(true);
    setError("");
    try {
      setDone(await api.restoreBackup(picked.file));
      setPicked(null);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Page>
        <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
          <Text style={styles.title}>Restored</Text>
          <View style={s.good}>
            <Text style={s.goodText}>
              ✓ Everything is back as it was on {new Date(done.made).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" })}.
            </Text>
          </View>
          <Text style={styles.body}>
            Everyone has been signed out, so each person signs in again with their own username and password. You can
            sign in with this server's admin password, as before.
          </Text>
          {!done.keysReadable ? (
            <View style={s.warn}>
              <Text style={s.warnText}>
                This server has a different DATA_KEY from the one the backup came from, so the saved AI keys and website
                logins can't be read. After signing in, type them in again in Me → AI model and Me → Logins for Buddy.
              </Text>
            </View>
          ) : null}
          <Text style={styles.body}>
            If people had added this app to their home screen from a different web address, they open the new address and
            add it again. Notifications and the phone calendar need turning on again there too.
          </Text>
          <Button title="Sign in again" onPress={() => setMe(null)} />
        </ScrollView>
      </Page>
    );
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 20 }}>
        <BackLink label="Me" fallback="/me" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Backup</Text>
          <Text style={styles.body}>
            Everything your family has on this server, in one file: accounts, chats, photos, family papers, and Buddy's
            lists, notes, reminders and calendar. Keep it safe, or use it to move to another Family Buddy.
          </Text>
        </View>

        <View style={{ gap: 10 }}>
          <SectionHeading>Download everything</SectionHeading>
          <View style={s.note}>
            <Text style={s.noteText}>
              🔒 Keep this file private: anyone who has it can read your family's chats and papers. Passwords are stored the
              safe way, and saved AI keys and website logins stay scrambled.
            </Text>
          </View>
          <Button title="Download everything" onPress={download} />
        </View>

        <View style={{ gap: 10 }}>
          <SectionHeading>Restore from a backup</SectionHeading>
          <Text style={styles.rowMeta}>
            Puts back everything from a backup file. It replaces what's on this server now, for the whole family, and signs
            everyone out. Use it to undo a mistake, or on a new Family Buddy when moving.
          </Text>
          {picked ? (
            <View style={s.confirm}>
              <Text style={s.confirmTitle}>Replace everything with this backup?</Text>
              <Text style={styles.rowMeta}>
                {picked.name} · {sizeOf(picked.size)}
                {"\n"}Anything added since the backup was made will be gone.
              </Text>
              <Button title="Yes, replace everything" onPress={restore} busy={busy} />
              {busy ? (
                <Text style={styles.rowMeta}>Restoring… keep this page open. A big backup can take a few minutes.</Text>
              ) : (
                <Button title="Cancel" kind="quiet" onPress={() => setPicked(null)} />
              )}
            </View>
          ) : (
            <Button title="Choose a backup file…" kind="outline" onPress={pick} />
          )}
        </View>

        <ErrorText>{error}</ErrorText>
      </ScrollView>
    </Page>
  );
}

function sizeOf(bytes: number) {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

const s = StyleSheet.create({
  note: { backgroundColor: "#E3F1E8", borderRadius: 12, padding: 12 },
  noteText: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: "#1F3D2A" },
  good: { backgroundColor: "#E3F1E8", borderRadius: 12, padding: 12 },
  goodText: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21, color: "#1F3D2A" },
  warn: { backgroundColor: "#FDF1DC", borderRadius: 12, padding: 12 },
  warnText: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: "#5C4310" },
  confirm: { backgroundColor: "#FBE9E6", borderRadius: 12, padding: 14, gap: 10 },
  confirmTitle: { fontFamily: font.bold, fontSize: 17, color: "#5E1A10" },
});
