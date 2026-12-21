// A password reset link, made by the family's admin when someone forgets their password
// (Me → their profile → Make a reset link). They pick a new password here, once.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";
import { Button, ErrorText, Field, Page, styles, Wordmark } from "@/lib/ui";

export default function ResetPassword() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { setMe } = useSession();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ valid: boolean; name?: string; username?: string } | null>(null);

  useEffect(() => {
    api.checkReset(code).then(setLink).catch(() => setLink({ valid: true }));
  }, [code]);

  async function submit() {
    setError("");
    if (password.length < 8) return setError("The password needs at least 8 characters.");
    if (password !== again) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const { me } = await api.reset(code, password);
      setMe(me);
      router.replace("/");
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
          <Text style={styles.title}>Pick a new password</Text>
          {link?.valid && link.name ? (
            <Text style={styles.body}>
              Hi {link.name}. Your username is {link.username}. Pick a new password, and you'll stay signed in on this device.
            </Text>
          ) : null}
        </View>
        {link === null ? <ActivityIndicator color={colors.red} /> : null}
        {link?.valid === false ? (
          <View style={{ gap: 16 }}>
            <ErrorText>This reset link has been used or has expired. Ask the admin for a new one.</ErrorText>
            <Button title="Go to sign in" onPress={() => router.replace("/sign-in")} />
          </View>
        ) : null}
        {link?.valid ? (
          <View style={{ gap: 16 }}>
            <Field label="New password (at least 8 characters)" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
            <Field label="New password again" value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
            <ErrorText>{error}</ErrorText>
            <Button title="Save and sign in" onPress={submit} busy={busy} />
          </View>
        ) : null}
      </ScrollView>
    </Page>
  );
}
