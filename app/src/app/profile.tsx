// Someone's profile: their name, photo, and a kid's class. The admin can change anyone's;
// grown-ups can change their own photo. Opened from Me with ?key=user:<id> or ?key=person:<id>.
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type FamilyPerson, type Person } from "@/lib/api";
import { Avatar } from "@/lib/Avatar";
import { BackLink } from "@/lib/BackLink";
import { formWith, pickPhoto } from "@/lib/pickFile";
import { reloadPhotos, usePhotos } from "@/lib/photos";
import { useSession } from "@/lib/session";
import { colors, font, personColour } from "@/lib/theme";
import { Button, ErrorText, Field, Page, styles } from "@/lib/ui";

type Who = { name: string; colour: string; about: string; kid?: FamilyPerson };

export default function Profile() {
  const { key = "" } = useLocalSearchParams<{ key: string }>();
  const { me, refresh } = useSession();
  const photos = usePhotos();
  const [who, setWho] = useState<Who | null>(null);
  const [className, setClassName] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"" | "photo" | "remove" | "class" | "name">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [reset, setReset] = useState<{ link: string; copied: boolean } | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const [kind, id] = key.split(":");
  const admin = me?.role === "admin";
  const mayChange = admin || key === `user:${me?.id}`;

  const load = useCallback(async () => {
    try {
      if (kind === "person") {
        const kid = (await api.people()).find((p) => p.id === id);
        if (!kid) return setError("That person couldn't be found.");
        setWho({ name: kid.name, colour: kid.colour, about: kid.class_name ? `Kid · Class ${kid.class_name}` : "Kid", kid });
        setClassName(kid.class_name);
      } else {
        const person = (await api.family()).find((p: Person) => p.id === id);
        if (!person) return setError("That person couldn't be found.");
        const isMe = person.id === me?.id;
        setName(person.name);
        setWho({ name: person.name, colour: isMe ? colors.red : personColour(person.name), about: person.role === "admin" ? "Grown-up · family admin" : "Grown-up" });
      }
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [kind, id, me?.id]);
  useEffect(() => {
    load();
  }, [load]);

  async function makeResetLink() {
    setError("");
    setResetBusy(true);
    try {
      const { link } = await api.makeResetLink(id);
      setReset({ link, copied: false });
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setResetBusy(false);
    }
  }

  async function copyResetLink() {
    if (!reset || !who) return;
    await Clipboard.setStringAsync(`Pick a new Family Buddy password here: ${reset.link}`);
    setReset({ ...reset, copied: true });
  }

  async function changePhoto() {
    setError("");
    setDone("");
    const picked = await pickPhoto();
    if (!picked) return;
    setBusy("photo");
    try {
      await api.uploadPhoto(key, formWith(picked));
      await reloadPhotos();
      setDone("Photo saved. The whole family sees it now.");
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function removePhoto() {
    setError("");
    setDone("");
    setBusy("remove");
    try {
      await api.removePhoto(key);
      await reloadPhotos();
      setDone("Photo removed.");
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function saveName() {
    if (!who) return;
    setError("");
    setDone("");
    setBusy("name");
    try {
      await api.renameGrownUp(id, name);
      // Your own name is in the greeting on Home, so fetch it again.
      if (key === `user:${me?.id}`) await refresh();
      await load();
      setDone("Name saved. Everyone sees the new name now.");
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function saveClass() {
    if (!who?.kid) return;
    setError("");
    setDone("");
    setBusy("class");
    try {
      await api.changePerson(who.kid.id, { class_name: className.trim() });
      await load();
      setDone("Class saved.");
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 18 }} keyboardShouldPersistTaps="handled">
        <BackLink label="Me" fallback="/me" />
        {!who && !error ? <ActivityIndicator color={colors.red} /> : null}
        {who ? (
          <>
            <View style={s.head}>
              <Avatar name={who.name} size={112} colour={who.colour} photoKey={key} />
              <Text style={styles.title}>{who.name}</Text>
              <Text style={s.about}>{who.about}</Text>
            </View>

            {mayChange ? (
              <View style={{ gap: 10 }}>
                <Button title={photos[key] ? "Change photo" : "Upload a photo"} onPress={changePhoto} busy={busy === "photo"} />
                {photos[key] ? <Button title="Remove photo" kind="quiet" onPress={removePhoto} busy={busy === "remove"} /> : null}
                <Text style={[styles.rowMeta, { textAlign: "center" }]}>Everyone in the family sees this photo.</Text>
              </View>
            ) : (
              <Text style={[styles.body, { textAlign: "center" }]}>Only the family admin can change {who.name}'s photo.</Text>
            )}

            {admin && !who.kid ? (
              <View style={{ gap: 10 }}>
                <Field label="Display name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={40} onSubmitEditing={saveName} />
                <Button title="Save name" kind="outline" onPress={saveName} busy={busy === "name"} />
              </View>
            ) : null}

            {admin && !who.kid && id !== me?.id ? (
              <View style={{ gap: 10 }}>
                <Text style={styles.rowText}>Forgot their password?</Text>
                <Text style={styles.rowMeta}>
                  Make a link and send it to {who.name}. They open it, pick a new password, and are signed out everywhere else. It works once and lasts 24 hours.
                </Text>
                {reset ? (
                  <View style={{ gap: 8 }}>
                    <Text style={s.link} selectable>{reset.link}</Text>
                    <Button title={reset.copied ? "Copied ✓" : "Copy link"} onPress={copyResetLink} kind="quiet" />
                  </View>
                ) : null}
                <Button title={reset ? "Make a new link" : "Make a reset link"} kind="outline" onPress={makeResetLink} busy={resetBusy} />
              </View>
            ) : null}

            {who.kid && admin ? (
              <View style={{ gap: 10 }}>
                <Field label="Class" value={className} onChangeText={setClassName} autoCapitalize="characters" placeholder="3B" />
                <Button title="Save class" kind="outline" onPress={saveClass} busy={busy === "class"} />
              </View>
            ) : null}

            {done ? <Text style={s.done} accessibilityRole="alert">{done}</Text> : null}
            <ErrorText>{error}</ErrorText>

            {who.kid ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push({ pathname: "/calendar/timetable", params: { name: who.name, from: "me" } })}
                style={styles.row}
              >
                <Text style={[styles.rowText, { flex: 1 }]}>{who.name}'s timetable</Text>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ) : null}
          </>
        ) : (
          <ErrorText>{error}</ErrorText>
        )}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  head: { alignItems: "center", gap: 8, paddingTop: 8 },
  about: { fontFamily: font.regular, fontSize: 15, color: colors.meta },
  link: { fontFamily: font.regular, fontSize: 14, color: colors.soft, textAlign: "center" },
  done: { fontFamily: font.semibold, fontSize: 14, color: "#1E6B3C", backgroundColor: "#E3F1E8", borderRadius: 10, padding: 12, overflow: "hidden" },
});
