// Admin only: Erase everything. Reached from the quiet link at the bottom of Backup. Offers a
// download first (ticked), and the button only works once ERASE is typed. Afterwards this Family
// Buddy is empty, and Backup offers "Import from a backup…". See server/src/backup.ts.
import { Redirect, router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Field, Page, styles } from "@/lib/ui";

export default function Erase() {
  const { me } = useSession();
  const [copyFirst, setCopyFirst] = useState(true);
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState<"" | "copying" | "erasing">("");
  const [error, setError] = useState("");

  if (me && me.role !== "admin") return <Redirect href="/me" />;
  const ready = typed.trim().toUpperCase() === "ERASE";

  async function erase() {
    if (!ready || step) return;
    setError("");
    try {
      if (copyFirst) {
        setStep("copying");
        await api.saveBackupCopy();
      }
      setStep("erasing");
      await api.eraseEverything();
      router.replace("/backup");
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setStep("");
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
        <BackLink label="Backup" fallback="/backup" />
        <Text style={styles.title}>Erase everything?</Text>
        <View style={s.danger}>
          <Text style={s.dangerTitle}>This can't be undone.</Text>
          <Text style={s.dangerText}>
            Every account except yours, all chats, photos, papers, and Buddy's lists, notes, reminders and calendar are
            deleted. Everyone else is signed out.
          </Text>
        </View>

        <Pressable
          accessibilityRole="checkbox"
          aria-checked={copyFirst}
          onPress={() => setCopyFirst(!copyFirst)}
          style={s.check}
        >
          <View style={[s.box, copyFirst && s.boxOn]}>{copyFirst ? <Text style={s.tick}>✓</Text> : null}</View>
          <Text style={styles.rowText}>Download a copy first</Text>
        </Pressable>

        <Field label="Type ERASE to confirm" value={typed} onChangeText={setTyped} autoCapitalize="characters" />
        <View style={ready ? null : { opacity: 0.4 }} pointerEvents={ready ? "auto" : "none"}>
          <Button title="Erase everything" onPress={erase} busy={Boolean(step)} />
        </View>
        {step === "copying" ? <Text style={styles.rowMeta}>Downloading a copy… then erasing.</Text> : null}
        {step === "erasing" ? <Text style={styles.rowMeta}>Erasing…</Text> : null}
        <ErrorText>{error}</ErrorText>
        {!step ? <Button title="Cancel" kind="quiet" onPress={() => router.back()} /> : null}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  danger: { backgroundColor: "#FBE9E6", borderRadius: 12, padding: 14, gap: 6 },
  dangerTitle: { fontFamily: font.bold, fontSize: 16, color: "#5E1A10" },
  dangerText: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: colors.meta },
  check: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colors.faint, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.done, borderColor: colors.done },
  tick: { color: colors.paper, fontFamily: font.bold, fontSize: 14 },
});
