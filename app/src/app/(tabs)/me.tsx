// Me: your profile, the family, what Buddy remembers, and (for the admin) invites and the AI model.
// Design: F-Settings.
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type FamilyPerson, type Person } from "@/lib/api";
import { useSession } from "@/lib/session";
import { colors, font, personColour } from "@/lib/theme";
import { Button, ErrorText, Field, Page, SectionHeading, styles } from "@/lib/ui";

function Avatar({ name, size, colour }: { name: string; size: number; colour: string }) {
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: colour }]}>
      <Text style={[s.avatarText, { fontSize: size * 0.42 }]}>{name.charAt(0).toUpperCase()}</Text>
    </View>
  );
}

function Row({ title, href }: { title: string; href: Href }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push(href)} style={styles.row}>
      <Text style={[styles.rowText, { flex: 1 }]}>{title}</Text>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

const roleName = (role: string) => (role === "admin" ? "Family admin" : "Grown-up");

export default function Me() {
  const { me, setMe } = useSession();
  const [family, setFamily] = useState<Person[]>([]);
  const [kids, setKids] = useState<FamilyPerson[]>([]);
  const [adding, setAdding] = useState(false);
  const [kidName, setKidName] = useState("");
  const [kidClass, setKidClass] = useState("");
  const [kidError, setKidError] = useState("");

  const loadFamily = useCallback(() => {
    api.family().then(setFamily).catch(() => {});
    api.people().then(setKids).catch(() => {});
  }, []);
  useFocusEffect(loadFamily);

  async function addKid() {
    setKidError("");
    if (!kidName.trim()) return setKidError("Type the child's name.");
    try {
      await api.addPerson(kidName.trim(), kidClass.trim());
      setKidName("");
      setKidClass("");
      setAdding(false);
      loadFamily();
    } catch (problem) {
      setKidError((problem as Error).message);
    }
  }

  async function signOut() {
    await api.signOut().catch(() => {});
    setMe(null);
    router.replace("/sign-in");
  }

  if (!me) return null;
  const admin = me.role === "admin";
  // You are the profile card, so you're not repeated in the family rows.
  const others = family.filter((p) => p.id !== me.id);

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 22 }}>
        <Text style={styles.title}>Me</Text>

        <View style={s.profile}>
          <Avatar name={me.name} size={60} colour={colors.red} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.profileName}>{me.name}</Text>
            <Text style={s.profileRole}>{admin ? "Grown-up · family admin" : "Grown-up"}</Text>
            <Text style={s.profileSub}>Signed in as @{me.username}</Text>
          </View>
        </View>

        <View style={{ gap: 4 }}>
          <SectionHeading>Family · {family.length + kids.length || 1} {family.length + kids.length === 1 ? "person" : "people"}</SectionHeading>
          <View>
            {others.map((p) => (
              <View key={p.id} style={[styles.row, { paddingVertical: 10 }]}>
                <Avatar name={p.name} size={32} colour={personColour(p.name)} />
                <Text style={s.personName}>{p.name}</Text>
                <Text style={[styles.rowMeta, { fontSize: 13, marginLeft: "auto" }]}>{roleName(p.role)}</Text>
              </View>
            ))}
            {kids.map((k) => (
              <Pressable
                key={k.id}
                accessibilityRole="link"
                aria-label={`${k.name}'s timetable`}
                onPress={() => router.push({ pathname: "/calendar/timetable", params: { name: k.name, from: "me" } })}
                style={[styles.row, { paddingVertical: 10 }]}
              >
                <Avatar name={k.name} size={32} colour={k.colour} />
                <Text style={s.personName}>{k.name}</Text>
                <Text style={[styles.rowMeta, { fontSize: 13, marginLeft: "auto" }]}>{k.class_name ? `Kid · Class ${k.class_name}` : "Kid"}</Text>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ))}
          </View>
          {adding ? (
            <View style={s.addKid}>
              <Field label="Child's name" value={kidName} onChangeText={setKidName} autoCapitalize="words" placeholder="Aarav" />
              <Field label="Class (optional)" value={kidClass} onChangeText={setKidClass} autoCapitalize="characters" placeholder="3B" onSubmitEditing={addKid} />
              <ErrorText>{kidError}</ErrorText>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}><Button title="Add" onPress={addKid} /></View>
                <View style={{ flex: 1 }}><Button title="Cancel" kind="outline" onPress={() => setAdding(false)} /></View>
              </View>
            </View>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => setAdding(true)} style={{ paddingTop: 10 }}>
              <Text style={s.invite}>+ Add a child</Text>
            </Pressable>
          )}
          {admin ? (
            <Pressable accessibilityRole="link" onPress={() => router.push("/invites")} style={{ paddingTop: 10 }}>
              <Text style={s.invite}>+ Invite someone</Text>
            </Pressable>
          ) : null}
        </View>

        {admin ? (
          <View style={{ gap: 4 }}>
            <SectionHeading>Buddy</SectionHeading>
            <View>
              <Row title="AI model" href="/ai" />
            </View>
          </View>
        ) : null}

        <View style={{ gap: 4 }}>
          <SectionHeading>For me</SectionHeading>
          <View>
            <Row title="What Buddy remembers about our family" href="/notes" />
            <Row title="Change password" href="/password" />
          </View>
        </View>

        <Button title="Sign out" onPress={signOut} kind="outline" />
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  profile: {
    flexDirection: "row", alignItems: "center", gap: 14, padding: 16,
    backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16,
  },
  profileName: { fontFamily: font.heavy, fontSize: 20, color: colors.ink },
  profileRole: { fontFamily: font.regular, fontSize: 14, color: colors.meta },
  profileSub: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  avatar: { alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: font.bold, color: colors.paper },
  personName: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  addKid: { gap: 12, paddingTop: 12 },
  invite: { fontFamily: font.semibold, fontSize: 15, color: colors.redText },
});
