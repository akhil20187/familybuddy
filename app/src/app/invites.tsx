// Admin only: make invite codes and see which have been used.
import * as Clipboard from "expo-clipboard";
import { Redirect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type Invite } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

const STATUS = { open: "Not used yet", used: "Used", expired: "Expired" } as const;

export default function Invites() {
  const { me } = useSession();
  const [made, setMade] = useState<{ code: string; link: string; expiresAt: string } | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => api.invites().then(setInvites).catch(() => {}), []);
  useEffect(() => {
    load();
  }, [load]);

  if (me && me.role !== "admin") return <Redirect href="/" />;

  async function make() {
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      setMade(await api.makeInvite());
      load();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!made) return;
    await Clipboard.setStringAsync(`Join our family on Buddy: ${made.link}\n(Code: ${made.code})`);
    setCopied(true);
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 22 }}>
        <BackLink label="Me" fallback="/me" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Invites</Text>
          <Text style={styles.body}>Each code works once and lasts 7 days. Send the link to one family member.</Text>
        </View>
        <Button title="Make an invite" onPress={make} busy={busy} />
        <ErrorText>{error}</ErrorText>
        {made && (
          <View style={s.card}>
            <Text style={s.code} selectable>{made.code}</Text>
            <Text style={s.link} selectable>{made.link}</Text>
            <Button title={copied ? "Copied ✓" : "Copy link"} onPress={copy} kind="quiet" />
          </View>
        )}
        {invites.length > 0 && (
          <View style={{ gap: 8 }}>
            <SectionHeading>Earlier invites</SectionHeading>
            {invites.map((i) => (
              <View key={i.code} style={s.row}>
                <Text style={s.rowCode}>{i.code}</Text>
                <Text style={s.rowStatus}>{i.status === "used" && i.usedBy ? `Used by ${i.usedBy}` : STATUS[i.status]}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 18, gap: 8, alignItems: "center" },
  code: { fontFamily: font.bold, fontSize: 32, letterSpacing: 2, color: colors.ink },
  link: { fontFamily: font.regular, fontSize: 14, color: colors.soft, textAlign: "center" },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowCode: { fontFamily: font.semibold, fontSize: 16, color: colors.ink, letterSpacing: 1 },
  rowStatus: { fontFamily: font.regular, fontSize: 15, color: colors.soft },
});
