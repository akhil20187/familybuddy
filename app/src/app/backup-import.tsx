// Admin only: Import from a backup. Only offered on an empty Family Buddy (a new server, or this
// one after erasing). The file is looked at on this device first, to show what's in it; then it
// is sent and brought in. Afterwards everyone signs in again. See server/src/backup.ts.
import * as DocumentPicker from "expo-document-picker";
import { Redirect } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { lookInside, type BackupSummary } from "@/lib/backupFile";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, styles } from "@/lib/ui";

type Picked = { name: string; file: Blob; summary: BackupSummary };

export default function Import() {
  const { me, setMe } = useSession();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ made: string; keysReadable: boolean } | null>(null);

  if (me && me.role !== "admin" && !done) return <Redirect href="/me" />;

  async function pick() {
    setError("");
    const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.length) return;
    const a = result.assets[0];
    try {
      const file = (a as { file?: File }).file ?? (await (await fetch(a.uri)).blob());
      setPicked({ name: a.name, file, summary: await lookInside(file) });
    } catch (problem) {
      setPicked(null);
      setError((problem as Error).message);
    }
  }

  async function bringIn() {
    if (!picked || sent !== null) return;
    setError("");
    setSent(0);
    try {
      setDone(await api.importBackup(picked.file, setSent));
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSent(null);
    }
  }

  if (done) {
    return (
      <Page>
        <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
          <Text style={styles.title}>Welcome back</Text>
          <View style={s.note}>
            <Text style={[s.noteText, { fontFamily: font.semibold }]}>✓ Your family is here, as it was on {day(done.made)}.</Text>
          </View>
          <Text style={styles.body}>
            Each person signs in with their own username and password from before. You still sign in with this server's admin
            password.
          </Text>
          {!done.keysReadable ? (
            <View style={s.warn}>
              <Text style={s.warnText}>
                This server has a different DATA_KEY, so type the AI key and website logins again in Me → AI model and Me →
                Logins for Buddy.
              </Text>
            </View>
          ) : null}
          <Text style={styles.body}>Send everyone the new web address so they can add it to their home screen.</Text>
          <Button title="Sign in again" onPress={() => setMe(null)} />
        </ScrollView>
      </Page>
    );
  }

  const sum = picked?.summary;
  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
        <BackLink label="Backup" fallback="/backup" />
        <Text style={styles.title}>Import from a backup</Text>
        <Text style={styles.body}>Bring your family from another Family Buddy. Pick the file you downloaded there.</Text>
        <Button title={picked ? picked.name : "Choose a backup file…"} kind="outline" onPress={sent === null ? pick : () => {}} />
        {sum ? (
          <View style={s.note}>
            <Text style={s.noteText}>
              {[
                `Made ${day(sum.made)}`,
                count(sum.grownUps, "grown-up"),
                count(sum.messages, "message"),
                count(sum.papers, "paper"),
                sum.lists === null ? null : count(sum.lists, "list"),
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
        ) : null}
        {picked ? <Button title="Import" onPress={bringIn} busy={sent !== null} /> : null}
        {sent !== null ? (
          <View style={{ gap: 6 }}>
            <View style={s.bar}>
              <View style={[s.fill, { width: `${Math.round(sent * 100)}%` }]} />
            </View>
            <Text style={styles.rowMeta}>
              {sent < 1 ? "Sending the file… keep this page open." : "Bringing your family in… keep this page open."}
            </Text>
          </View>
        ) : null}
        <ErrorText>{error}</ErrorText>
      </ScrollView>
    </Page>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" });
const count = (n: number, what: string) => `${n.toLocaleString()} ${what}${n === 1 ? "" : "s"}`;

const s = StyleSheet.create({
  note: { backgroundColor: "#E3F1E8", borderRadius: 12, padding: 12 },
  noteText: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: "#1F3D2A" },
  warn: { backgroundColor: "#FDF1DC", borderRadius: 12, padding: 12 },
  warnText: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: "#5C4310" },
  bar: { height: 8, backgroundColor: colors.line, borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: colors.red },
});
