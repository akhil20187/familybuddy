// The first thing a family's admin sees after picking their password: what's next, in two steps.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { brand, saveFamilyName, useFamilyName } from "@/lib/familyName";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { BuddyIcon, Button, Field, Page, Problem, styles } from "@/lib/ui";

const STEPS = [
  { title: "Connect an AI service", about: "Buddy needs one to understand and answer you. About 3 minutes; you'll need a key from the service." },
  { title: "Bring in your family", about: "Send each grown-up their own invite link, and add the kids by name." },
];

export default function Welcome() {
  const { me } = useSession();
  const first = me?.name.split(" ")[0] ?? "";
  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 40, gap: 28 }}>
        <BuddyIcon size={84} />
        <View style={{ gap: 8 }}>
          <Text style={styles.title}>Hi {first}! Let's get Buddy ready for your family</Text>
          <Text style={styles.body}>Two quick steps, and then you can start asking Buddy for help.</Text>
        </View>
        <FamilyNameCard />
        <View style={{ gap: 18 }}>
          {STEPS.map((step, i) => (
            <View key={step.title} style={s.step}>
              <View style={s.number}><Text style={s.numberText}>{i + 1}</Text></View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={s.stepTitle}>{step.title}</Text>
                <Text style={styles.rowMeta}>{step.about}</Text>
              </View>
            </View>
          ))}
        </View>
        <View style={{ gap: 4 }}>
          <Button title="Let's go" onPress={() => router.push("/welcome/ai")} />
          <Button title="I'll do this later" kind="quiet" onPress={() => router.replace("/")} />
        </View>
      </ScrollView>
    </Page>
  );
}

/** The family's name from the sign-up ("Raos Buddy"), with a way to change it. */
function FamilyNameCard() {
  const name = useFamilyName();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // No name yet (a server set up by hand, without the sign-up): ask for one straight away.
  useEffect(() => {
    api.familyName().then((r) => { if (!r.name) setDraft((d) => d ?? ""); }, () => {});
  }, []);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await saveFamilyName(draft ?? "");
      setDraft(null);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (draft !== null) {
    return (
      <View style={s.nameCard}>
        <Field label="Your family's name" value={draft} onChangeText={setDraft} autoCapitalize="words" placeholder="Sharma" onSubmitEditing={save} />
        <Text style={styles.rowMeta}>Everyone in the family sees "{brand(draft.trim() || "Sharma")}".</Text>
        {error ? <Problem title="Couldn't save the name">{error}</Problem> : null}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}><Button title="Save" onPress={save} busy={busy} /></View>
          {name ? <View style={{ flex: 1 }}><Button title="Cancel" kind="outline" onPress={() => setDraft(null)} /></View> : null}
        </View>
      </View>
    );
  }
  return (
    <View style={[s.nameCard, s.nameRow]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowMeta}>Your Buddy is called</Text>
        <Text style={s.name}>{brand(name)}</Text>
      </View>
      <Pressable accessibilityRole="button" aria-label="Change the family's name" onPress={() => setDraft(name)} hitSlop={8}>
        <Text style={styles.link}>Change</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  nameCard: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 16, gap: 12 },
  nameRow: { flexDirection: "row", alignItems: "center" },
  name: { fontFamily: font.logo, fontSize: 22, color: colors.ink, letterSpacing: -0.5 },
  step: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  number: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
  numberText: { fontFamily: font.bold, fontSize: 16, color: colors.paper },
  stepTitle: { fontFamily: font.semibold, fontSize: 17, color: colors.ink },
});
