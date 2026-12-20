// The first thing a family's admin sees after picking their password: what's next, in two steps.
import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { BuddyIcon, Button, Page, styles } from "@/lib/ui";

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

const s = StyleSheet.create({
  step: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  number: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
  numberText: { fontFamily: font.bold, fontSize: 16, color: colors.paper },
  stepTitle: { fontFamily: font.semibold, fontSize: 17, color: colors.ink },
});
