// First-run setup, step 2: invite the other grown-ups (each gets their own sign-in) and add the kids.
import * as Clipboard from "expo-clipboard";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { api, ApiError } from "@/lib/api";
import { Avatar } from "@/lib/Avatar";
import { useFamily } from "@/lib/family";
import { useSession } from "@/lib/session";
import { SetupSteps } from "@/lib/SetupSteps";
import { colors, font } from "@/lib/theme";
import { Button, Field, Page, Problem, SectionHeading, styles } from "@/lib/ui";

type Made = { code: string; link: string; expiresAt: string };

const message = (made: Made) => `Join our family on Buddy: ${made.link}\n(Code: ${made.code})`;

export default function SetupFamily() {
  const { me } = useSession();
  const { members, reload } = useFamily(me?.id);
  const [made, setMade] = useState<Made | null>(null);
  const [sent, setSent] = useState(0);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kidName, setKidName] = useState("");
  const [inviteError, setInviteError] = useState<unknown>(null);
  const [kidError, setKidError] = useState("");
  const kids = members.filter((m) => m.kind === "kid");
  const grownUps = members.filter((m) => m.kind === "grown-up" && !m.isMe);

  async function makeInvite() {
    setBusy(true);
    setInviteError(null);
    setCopied(false);
    try {
      if (made) setSent(sent + 1);
      setMade(await api.makeInvite());
    } catch (problem) {
      setInviteError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    if (!made) return;
    if (Platform.OS === "web" && typeof navigator !== "undefined" && !navigator.share) {
      await Clipboard.setStringAsync(message(made));
      return setCopied(true);
    }
    await Share.share({ message: message(made) }).catch(() => {});
  }

  async function copy() {
    if (!made) return;
    await Clipboard.setStringAsync(message(made));
    setCopied(true);
  }

  async function addKid() {
    setKidError("");
    if (!kidName.trim()) return setKidError("Type the child's name first.");
    try {
      await api.addPerson(kidName.trim(), "");
      setKidName("");
      reload();
    } catch (problem) {
      setKidError(problem instanceof ApiError && problem.status === 0 ? "Can't reach your family server. Check your internet and try again." : (problem as Error).message);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 24 }} keyboardShouldPersistTaps="handled">
        <SetupSteps step={2} />
        <View style={{ gap: 8 }}>
          <Text style={styles.title}>Bring in your family</Text>
          <Text style={styles.body}>Buddy works best when everyone's in: shared lists, one family calendar, and reminders for the right person.</Text>
        </View>

        <View style={{ gap: 10 }}>
          <SectionHeading>Grown-ups</SectionHeading>
          <Text style={styles.rowMeta}>Each grown-up gets their own sign-in and private chats. An invite link works once, for one person, for 7 days.</Text>
          {grownUps.map((p) => (
            <View key={p.name} style={styles.row}>
              <Avatar name={p.name} size={32} colour={p.colour} />
              <Text style={[styles.rowText, { flex: 1 }]}>{p.name}</Text>
              <Text style={styles.rowMeta}>Joined</Text>
            </View>
          ))}
          {made ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>Invite link ready</Text>
              <Text style={s.link} selectable>{made.link}</Text>
              <Button title="Send on WhatsApp" onPress={() => Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message(made))}`)} />
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}><Button title="Share…" kind="outline" onPress={share} /></View>
                <View style={{ flex: 1 }}><Button title={copied ? "Copied ✓" : "Copy"} kind="outline" onPress={copy} /></View>
              </View>
            </View>
          ) : null}
          {sent > 0 ? <Text style={styles.rowMeta}>{sent} more {sent === 1 ? "invite" : "invites"} made. See them all in Me → Invites.</Text> : null}
          {inviteError ? (
            <Problem title="Couldn't make an invite" action={{ title: "Try again", onPress: makeInvite }}>
              {inviteError instanceof ApiError && inviteError.status === 0
                ? "Can't reach your family server. Check your internet and try again."
                : `${(inviteError as Error).message} You can also make invites later in Me → Invites.`}
            </Problem>
          ) : null}
          {inviteError ? null : <Button title={made ? "Make another invite" : "Make an invite link"} kind={made ? "outline" : "main"} onPress={makeInvite} busy={busy} />}
        </View>

        <View style={{ gap: 10 }}>
          <SectionHeading>Kids</SectionHeading>
          <Text style={styles.rowMeta}>Kids don't need an account. Add them by name so Buddy knows their timetable and reminders. They can use the family iPad.</Text>
          {kids.map((k) => (
            <View key={k.name} style={styles.row}>
              <Avatar name={k.name} size={32} colour={k.colour} />
              <Text style={[styles.rowText, { flex: 1 }]}>{k.name}</Text>
            </View>
          ))}
          <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-end" }}>
            <View style={{ flex: 1 }}>
              <Field label="Child's name" value={kidName} onChangeText={setKidName} autoCapitalize="words" placeholder="Riya" onSubmitEditing={addKid} />
            </View>
            <Pressable accessibilityRole="button" onPress={addKid} style={s.add}>
              <Text style={s.addText}>Add</Text>
            </Pressable>
          </View>
          {kidError ? <Problem title="Couldn't add">{kidError}</Problem> : null}
        </View>

        <View style={{ gap: 4 }}>
          <Button title="Done" onPress={() => router.push("/welcome/done")} />
          <Button title="Skip for now" kind="quiet" onPress={() => router.push("/welcome/done")} />
        </View>
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 16, gap: 12 },
  cardTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  link: { fontFamily: font.regular, fontSize: 14, color: colors.meta },
  add: { backgroundColor: colors.ink, borderRadius: 12, paddingHorizontal: 20, height: 48, justifyContent: "center" },
  addText: { fontFamily: font.bold, fontSize: 16, color: colors.paper },
});
