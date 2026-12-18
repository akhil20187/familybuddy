// Me: your profile, the family, what Buddy remembers, and (for the admin) invites and the AI model.
// Design: F-Settings.
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type FamilyPerson, type Person } from "@/lib/api";
import { Avatar } from "@/lib/Avatar";
import { saveFamilyName, useFamilyName } from "@/lib/familyName";
import { InstallRow } from "@/lib/InstallBanner";
import { forgetThisDevice } from "@/lib/notifications";
import { useSession } from "@/lib/session";
import { colors, font, personColour } from "@/lib/theme";
import { Button, ErrorText, Field, Page, SectionHeading, styles } from "@/lib/ui";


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
  const { me, setMe, device, setDevice } = useSession();
  const [ipadStep, setIpadStep] = useState<"" | "ask" | "busy">("");
  const familyName = useFamilyName();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [nameError, setNameError] = useState("");
  const [ipadError, setIpadError] = useState("");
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
    // This device stops getting your notifications.
    await forgetThisDevice();
    await api.signOut().catch(() => {});
    setMe(null);
    // On the family iPad, signing out hands it back to the kids.
    router.replace(device.familyIpad ? "/who" : "/sign-in");
  }

  if (!me) return null;
  const admin = me.role === "admin";
  // You are the profile card, so you're not repeated in the family rows.
  const others = family.filter((p) => p.id !== me.id);

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 22 }}>
        <Text style={styles.title}>Me</Text>

        <Pressable accessibilityRole="link" aria-label="Your profile and photo" onPress={() => router.push({ pathname: "/profile", params: { key: `user:${me.id}` } })} style={s.profile}>
          <Avatar name={me.name} size={60} colour={colors.red} photoKey={`user:${me.id}`} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.profileName}>{me.name}</Text>
            <Text style={s.profileRole}>{admin ? "Grown-up · family admin" : "Grown-up"}</Text>
            <Text style={s.profileSub}>Signed in as @{me.username}</Text>
          </View>
          <View style={s.edit}><Text style={s.editText}>Edit</Text></View>
        </Pressable>

        <View style={{ gap: 4 }}>
          <View style={{ paddingBottom: 12, gap: 6 }}>
            <SectionHeading>Family name</SectionHeading>
            {nameDraft === null ? (
              <Pressable accessibilityRole="button" aria-label="Change the family name" onPress={() => { setNameError(""); setNameDraft(familyName); }} style={styles.row}>
                <Text style={[s.personName, { flex: 1 }]}>{familyName ? `${familyName} Buddy` : "Not set yet · shows as FamilyBuddy"}</Text>
                <Text style={s.invite}>Change</Text>
              </Pressable>
            ) : (
              <View style={s.addKid}>
                <Field label="Family name" value={nameDraft} onChangeText={setNameDraft} autoCapitalize="words" placeholder="Sharma" />
                <Text style={styles.rowMeta}>Shows as "{nameDraft.trim() || "Sharma"} Buddy" for the whole family.</Text>
                <ErrorText>{nameError}</ErrorText>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      title="Save"
                      onPress={async () => {
                        try {
                          await saveFamilyName(nameDraft);
                          setNameDraft(null);
                        } catch (problem) {
                          setNameError((problem as Error).message);
                        }
                      }}
                    />
                  </View>
                  <View style={{ flex: 1 }}><Button title="Cancel" kind="outline" onPress={() => setNameDraft(null)} /></View>
                </View>
              </View>
            )}
          </View>
          <SectionHeading>Family · {family.length + kids.length || 1} {family.length + kids.length === 1 ? "person" : "people"}</SectionHeading>
          <View>
            {others.map((p) => {
              const inner = (
                <>
                  <Avatar name={p.name} size={32} colour={personColour(p.name)} photoKey={`user:${p.id}`} />
                  <Text style={s.personName}>{p.name}</Text>
                  <Text style={[styles.rowMeta, { fontSize: 13, marginLeft: "auto" }]}>{roleName(p.role)}</Text>
                  {admin ? <Text style={styles.chevron}>›</Text> : null}
                </>
              );
              return admin ? (
                <Pressable key={p.id} accessibilityRole="link" aria-label={`${p.name}'s profile`} onPress={() => router.push({ pathname: "/profile", params: { key: `user:${p.id}` } })} style={[styles.row, { paddingVertical: 10 }]}>
                  {inner}
                </Pressable>
              ) : (
                <View key={p.id} style={[styles.row, { paddingVertical: 10 }]}>{inner}</View>
              );
            })}
            {kids.map((k) => (
              <Pressable
                key={k.id}
                accessibilityRole="link"
                aria-label={admin ? `${k.name}'s profile` : `${k.name}'s timetable`}
                onPress={() =>
                  admin
                    ? router.push({ pathname: "/profile", params: { key: `person:${k.id}` } })
                    : router.push({ pathname: "/calendar/timetable", params: { name: k.name, from: "me" } })
                }
                style={[styles.row, { paddingVertical: 10 }]}
              >
                <Avatar name={k.name} size={32} colour={k.colour} photoKey={`person:${k.id}`} />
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

        <View style={{ gap: 4 }}>
          <SectionHeading>About the family</SectionHeading>
          <View>
            <Row title="What Buddy remembers about each of us" href="/family-facts" />
          </View>
        </View>

        {admin ? (
          <View style={{ gap: 4 }}>
            <SectionHeading>Buddy</SectionHeading>
            <View>
              <Row title="AI model" href="/ai" />
              <Row title="Logins for Buddy" href="/logins" />
            </View>
          </View>
        ) : null}

        {admin ? (
          <View style={{ gap: 4 }}>
            <SectionHeading>Keeping it safe</SectionHeading>
            <View>
              <Row title="Backup" href="/backup" />
            </View>
          </View>
        ) : null}

        <View style={{ gap: 4 }}>
          <SectionHeading>For me</SectionHeading>
          <View>
            <Row title="Notifications" href="/notifications" />
            <Row title="Files" href="/files" />
            <Row title="Change password" href="/password" />
            <InstallRow />
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <SectionHeading>Kids' iPad</SectionHeading>
          {device.familyIpad ? (
            <>
              <Text style={styles.rowMeta}>This is the family iPad. When you sign out, it goes back to "Who's using?" for the kids.</Text>
              <Button
                title="Stop using this as the family iPad"
                kind="quiet"
                onPress={async () => {
                  await api.forgetFamilyIpad().catch(() => {});
                  setDevice({ familyIpad: false, kid: null });
                }}
              />
            </>
          ) : ipadStep ? (
            <View style={s.addKid}>
              <Text style={styles.rowText}>
                Make this the kids' iPad? You'll be signed out here, and it will open on "Who's using?" so each kid
                taps their photo. Kids only see their own chats, timetable and the groceries.
              </Text>
              <ErrorText>{ipadError}</ErrorText>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Yes, make it the kids' iPad"
                    busy={ipadStep === "busy"}
                    onPress={async () => {
                      setIpadStep("busy");
                      setIpadError("");
                      try {
                        await forgetThisDevice();
                        await api.makeFamilyIpad();
                        setDevice({ familyIpad: true, kid: null });
                        setMe(null);
                        router.replace("/who");
                      } catch (problem) {
                        setIpadError((problem as Error).message);
                        setIpadStep("ask");
                      }
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}><Button title="Cancel" kind="outline" onPress={() => setIpadStep("")} /></View>
              </View>
            </View>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => setIpadStep("ask")} style={styles.row}>
              <Text style={[styles.rowText, { flex: 1 }]}>Make this the kids' iPad</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          )}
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
  edit: { backgroundColor: colors.fill, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, alignSelf: "flex-start" },
  editText: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  profileName: { fontFamily: font.display, fontSize: 20, color: colors.ink },
  profileRole: { fontFamily: font.regular, fontSize: 14, color: colors.meta },
  profileSub: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  personName: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  addKid: { gap: 12, paddingTop: 12 },
  invite: { fontFamily: font.semibold, fontSize: 15, color: colors.redText },
});
