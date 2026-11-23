// Me: your profile, the family, what Buddy remembers, and (for the admin) invites and the AI model.
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type Person } from "@/lib/api";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Page, styles } from "@/lib/ui";

function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[s.avatarText, { fontSize: size * 0.42 }]}>{name.charAt(0).toUpperCase()}</Text>
    </View>
  );
}

function Row({ title, detail, href, onPress, danger }: { title: string; detail?: string; href?: Href; onPress?: () => void; danger?: boolean }) {
  return (
    <Pressable accessibilityRole={href ? "link" : "button"} onPress={href ? () => router.push(href) : onPress} style={s.row}>
      <Text style={[s.rowTitle, danger && { color: colors.redDark }]}>{title}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {detail ? <Text style={s.rowDetail}>{detail}</Text> : null}
        {href ? <Text style={s.chevron}>›</Text> : null}
      </View>
    </Pressable>
  );
}

export default function Me() {
  const { me, setMe } = useSession();
  const [family, setFamily] = useState<Person[]>([]);

  useFocusEffect(
    useCallback(() => {
      api.family().then(setFamily).catch(() => {});
    }, []),
  );

  async function signOut() {
    await api.signOut().catch(() => {});
    setMe(null);
    router.replace("/sign-in");
  }

  if (!me) return null;
  const admin = me.role === "admin";

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 22 }}>
        <Text style={styles.title}>Me</Text>

        <View style={[s.card, s.profile]}>
          <Avatar name={me.name} size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.profileName}>{me.name}</Text>
            <Text style={s.rowDetail}>@{me.username} · {admin ? "Family admin" : "Family member"}</Text>
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={s.section}>Family · {family.length} {family.length === 1 ? "person" : "people"}</Text>
          <View style={s.card}>
            {family.map((p, i) => (
              <View key={p.id} style={[s.person, i > 0 && s.divider]}>
                <Avatar name={p.name} />
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle}>{p.name}{p.id === me.id ? " (you)" : ""}</Text>
                  <Text style={s.rowDetail}>{p.role === "admin" ? "Family admin" : "Member"}</Text>
                </View>
              </View>
            ))}
            {admin ? (
              <View style={s.divider}>
                <Row title="+ Invite someone" href="/invites" />
              </View>
            ) : null}
          </View>
        </View>

        {admin ? (
          <View style={{ gap: 8 }}>
            <Text style={s.section}>Buddy</Text>
            <View style={s.card}>
              <Row title="AI model" href="/ai" />
            </View>
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <Text style={s.section}>For me</Text>
          <View style={s.card}>
            <Row title="What Buddy remembers about our family" href="/notes" />
            <View style={s.divider}><Row title="Change password" href="/password" /></View>
            <View style={s.divider}><Row title="Sign out" onPress={signOut} danger /></View>
          </View>
        </View>
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16 },
  profile: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16 },
  profileName: { fontFamily: font.bold, fontSize: 22, color: colors.ink },
  avatar: { backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: font.bold, color: colors.cream },
  section: { fontFamily: font.semibold, fontSize: 14, color: colors.soft, textTransform: "uppercase", letterSpacing: 0.6 },
  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 15 },
  rowTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  rowDetail: { fontFamily: font.regular, fontSize: 14, color: colors.soft },
  chevron: { fontFamily: font.semibold, fontSize: 22, color: colors.soft },
});
