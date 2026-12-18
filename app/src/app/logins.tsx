// Admin only: Logins for Buddy (the vault). Website logins Buddy can sign in with when you ask,
// after you tap Yes (or once "Always allow"). Passwords are kept locked on the family server,
// never shown again, and never seen by the AI model: the browser fills them in itself.
import { Redirect, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type SavedLogin } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Field, Page, SectionHeading, styles } from "@/lib/ui";

type Draft = { id?: number; name: string; url: string; username: string; password: string };
const EMPTY: Draft = { name: "", url: "https://", username: "", password: "" };
const host = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};

export default function Logins() {
  const { me } = useSession();
  const [logins, setLogins] = useState<SavedLogin[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sheetError, setSheetError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = useCallback(async () => {
    try {
      setLogins(await api.logins());
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (me && me.role !== "admin") return <Redirect href="/me" />;

  async function save() {
    if (!draft) return;
    setBusy(true);
    setSheetError("");
    try {
      if (draft.id) {
        await api.changeLogin(draft.id, { name: draft.name, url: draft.url, username: draft.username, password: draft.password });
      } else {
        await api.addLogin(draft);
      }
      setDraft(null);
      load();
    } catch (problem) {
      setSheetError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!draft?.id) return;
    setBusy(true);
    try {
      await api.removeLogin(draft.id);
      setDraft(null);
      setConfirmRemove(false);
      load();
    } catch (problem) {
      setSheetError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function askAgain(login: SavedLogin) {
    try {
      await api.askAgainForLogin(login.id);
      load();
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
        <BackLink label="Me" fallback="/me" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Logins for Buddy</Text>
          <Text style={styles.body}>
            Save a website's login and Buddy can sign in for you, like "check the school portal for homework". Buddy asks
            before each sign-in (or never again, if you tap "Always allow").
          </Text>
        </View>
        <View style={s.safe}>
          <Text style={s.safeText}>
            🔒 Passwords are locked on your family server and never shown again, not even here. The AI model never sees them:
            the browser fills them in itself, only on the website you saved. Any grown-up in the family can ask Buddy to use
            them (never the kids). If a site asks for a one-time code, Buddy shows a code box in your chat, and the code goes
            straight to the site. Only you (the admin) can see this page.
          </Text>
        </View>

        <ErrorText>{error}</ErrorText>
        {logins && !logins.length ? <Text style={styles.body}>No logins saved yet.</Text> : null}
        {logins?.length ? (
          <View style={{ gap: 2 }}>
            <SectionHeading>Saved logins</SectionHeading>
            {logins.map((l) => (
              <View key={l.id} style={styles.row}>
                <Pressable
                  accessibilityRole="button"
                  aria-label={`Change ${l.name}`}
                  onPress={() => { setSheetError(""); setConfirmRemove(false); setDraft({ id: l.id, name: l.name, url: l.url, username: l.username, password: "" }); }}
                  style={{ flex: 1, gap: 2 }}
                >
                  <Text style={s.name}>{l.name}</Text>
                  <Text style={styles.rowMeta}>{host(l.url)} · {l.username}</Text>
                  <Text style={[styles.rowMeta, { fontSize: 13 }]}>{l.alwaysAllowed ? "Always allowed: Buddy signs in without asking" : "Asks you every time"}</Text>
                </Pressable>
                {l.alwaysAllowed ? (
                  <Pressable accessibilityRole="button" onPress={() => askAgain(l)} hitSlop={8}>
                    <Text style={styles.link}>Ask again</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        <Button title="Add a login" onPress={() => { setSheetError(""); setDraft({ ...EMPTY }); }} />
      </ScrollView>

      <Modal visible={Boolean(draft)} transparent animationType="slide" onRequestClose={() => setDraft(null)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setDraft(null)} style={s.scrim} />
        {draft ? (
          <ScrollView style={s.sheet} contentContainerStyle={{ gap: 12, padding: 20, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
            <Text style={s.sheetTitle}>{draft.id ? "Change login" : "Add a login"}</Text>
            <Field label="Name" value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })} autoCapitalize="words" placeholder="School portal" />
            <Field
              label="Sign-in page address"
              value={draft.url}
              onChangeText={(v) => setDraft({ ...draft, url: v })}
              autoCapitalize="none"
              keyboardType="url"
              placeholder="https://portal.school.in/login"
            />
            <Field label="Username or email" value={draft.username} onChangeText={(v) => setDraft({ ...draft, username: v })} autoCapitalize="none" />
            <Field
              label={draft.id ? "Password (leave empty to keep the saved one)" : "Password"}
              value={draft.password}
              onChangeText={(v) => setDraft({ ...draft, password: v })}
              secureTextEntry
              autoCapitalize="none"
            />
            <ErrorText>{sheetError}</ErrorText>
            <Button title={draft.id ? "Save changes" : "Save login"} onPress={save} busy={busy} />
            {draft.id ? (
              confirmRemove ? (
                <View style={{ gap: 8 }}>
                  <Text style={styles.rowText}>Remove {draft.name}? Buddy won't be able to sign in there any more.</Text>
                  <Button title="Yes, remove it" kind="outline" onPress={remove} busy={busy} />
                  <Button title="Keep it" kind="quiet" onPress={() => setConfirmRemove(false)} />
                </View>
              ) : (
                <Button title="Remove login" kind="quiet" onPress={() => setConfirmRemove(true)} />
              )
            ) : null}
          </ScrollView>
        ) : null}
      </Modal>
    </Page>
  );
}

const s = StyleSheet.create({
  safe: { backgroundColor: "#E3F1E8", borderRadius: 12, padding: 12 },
  safeText: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: "#1F3D2A" },
  name: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  scrim: { flex: 1, backgroundColor: "rgba(26,26,26,0.35)" },
  sheet: { maxHeight: "85%", backgroundColor: colors.cream, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetTitle: { fontFamily: font.display, fontSize: 22, color: colors.ink },
});
