// The admin's one-time sign-in link, emailed when a family's own Family Buddy is made for them.
// They pick their name and password here, once; after that they sign in like everyone else.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";
import { Button, ErrorText, Field, Page, styles, Wordmark } from "@/lib/ui";

export default function SetUpAdmin() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { setMe } = useSession();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [linkOk, setLinkOk] = useState<boolean | null>(null);

  useEffect(() => {
    api.checkSetup(code).then((r) => setLinkOk(r.valid)).catch(() => setLinkOk(true));
  }, [code]);

  async function submit() {
    setError("");
    if (!name.trim()) return setError("Type your name.");
    if (password.length < 8) return setError("The password needs at least 8 characters.");
    if (password !== again) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const { me } = await api.setup(code, name.trim(), password);
      setMe(me);
      // First time in: walk the admin through connecting an AI service and inviting the family.
      router.replace("/welcome");
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 40, gap: 24 }} keyboardShouldPersistTaps="handled">
        <Wordmark size={30} />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Welcome to your Family Buddy</Text>
          <Text style={styles.body}>
            You're the family's admin. Your username is admin. Pick your name and a password, and you'll stay signed in on this device.
          </Text>
        </View>
        {linkOk === null ? <ActivityIndicator color={colors.red} /> : null}
        {linkOk === false ? (
          <View style={{ gap: 16 }}>
            <ErrorText>This sign-in link has already been used. Sign in with your username and password.</ErrorText>
            <Button title="Go to sign in" onPress={() => router.replace("/sign-in")} />
          </View>
        ) : null}
        {linkOk ? (
          <View style={{ gap: 16 }}>
            <Field label="Your name" value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" placeholder="Asha" />
            <Field label="Password (at least 8 characters)" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
            <Field label="Password again" value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
            <ErrorText>{error}</ErrorText>
            <Button title="Start using Family Buddy" onPress={submit} busy={busy} />
          </View>
        ) : null}
      </ScrollView>
    </Page>
  );
}
