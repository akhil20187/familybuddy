import { Link } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Button, ErrorText, Field, Page, styles, Wordmark } from "@/lib/ui";

export default function SignIn() {
  const { refresh } = useSession();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError("");
    if (!username.trim() || !password) return setError("Type your username and password.");
    setBusy(true);
    try {
      await api.signIn(username, password);
      await refresh();
    } catch (problem) {
      setError(problem instanceof ApiError && problem.status !== 0 ? "Wrong username or password." : (problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <View style={{ flex: 1, justifyContent: "center", gap: 28 }}>
        <Wordmark size={34} />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Sign in</Text>
          <Text style={styles.body}>Welcome back. You'll stay signed in on this device.</Text>
        </View>
        <View style={{ gap: 16 }}>
          <Field label="Username" value={username} onChangeText={setUsername} autoComplete="username" textContentType="username" />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            onSubmitEditing={submit}
          />
          <ErrorText>{error}</ErrorText>
          <Button title="Sign in" onPress={submit} busy={busy} />
        </View>
        <Link href="/join" style={[styles.quietText, { textAlign: "center" }]}>
          I have an invite code
        </Link>
      </View>
    </Page>
  );
}
