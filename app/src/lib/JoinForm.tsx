// Joining the family with an invite code: used by /join (type the code) and /join/CODE (from the link).
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { api } from "./api";
import { useSession } from "./session";
import { Button, ErrorText, Field, Page, styles, Wordmark } from "./ui";

export function JoinForm({ code: fromLink = "" }: { code?: string }) {
  const { setMe } = useSession();
  const [code, setCode] = useState(fromLink);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError("");
    if (!code.trim()) return setError("Type the invite code you were sent.");
    if (!name.trim()) return setError("Type your name.");
    if (password.length < 8) return setError("The password needs at least 8 characters.");
    setBusy(true);
    try {
      const { me } = await api.join(code.trim(), name.trim(), username.trim().toLowerCase(), password);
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
          <Text style={styles.title}>Join the family</Text>
          <Text style={styles.body}>Pick a username and a password. You'll stay signed in on this device.</Text>
        </View>
        <View style={{ gap: 16 }}>
          {!fromLink && <Field label="Invite code" value={code} onChangeText={setCode} autoCapitalize="characters" placeholder="ABCD-EFGH" />}
          <Field label="Your name" value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" placeholder="Asha" />
          <Field label="Username" value={username} onChangeText={setUsername} autoComplete="username" placeholder="asha" />
          <Field label="Password (at least 8 characters)" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
          <ErrorText>{error}</ErrorText>
          <Button title="Join" onPress={submit} busy={busy} />
        </View>
      </ScrollView>
    </Page>
  );
}
