// Change your own password.
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { api, ApiError } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Field, Page, styles } from "@/lib/ui";

export default function Password() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError("");
    setDone(false);
    if (next.length < 8) return setError("The new password needs at least 8 characters.");
    if (next !== again) return setError("The two new passwords don't match.");
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setDone(true);
      setCurrent("");
      setNext("");
      setAgain("");
    } catch (problem) {
      const p = problem as ApiError;
      setError(p.status === 400 || p.status === 401 ? "Your current password isn't right." : p.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 20 }} keyboardShouldPersistTaps="handled">
        <BackLink label="Me" fallback="/me" />
        <Text style={styles.title}>Change password</Text>
        <View style={{ gap: 16 }}>
          <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
          <Field label="New password (at least 8 characters)" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" />
          <Field label="New password again" value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" onSubmitEditing={save} />
          <ErrorText>{error}</ErrorText>
          {done ? <Text style={{ fontFamily: font.semibold, fontSize: 15, color: colors.ink }}>Password changed ✓</Text> : null}
          <Button title="Change password" onPress={save} busy={busy} />
        </View>
      </ScrollView>
    </Page>
  );
}
