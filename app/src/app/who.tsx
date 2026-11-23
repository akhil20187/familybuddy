// The family iPad's first screen: "Who's using?". Each kid taps their own photo to get into
// their space; a grown-up can still sign in with the small link at the bottom.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { api, type Kid } from "@/lib/api";
import { Avatar } from "@/lib/Avatar";
import { brand, useFamilyName } from "@/lib/familyName";
import { reloadPhotos } from "@/lib/photos";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { DoorwayIcon, ErrorText } from "@/lib/ui";

export default function Who() {
  const { setDevice } = useSession();
  const familyName = useFamilyName();
  const { width } = useWindowDimensions();
  const [kids, setKids] = useState<Kid[] | null>(null);
  const [picking, setPicking] = useState("");
  const [error, setError] = useState("");
  const size = width >= 700 ? 160 : 112;

  useEffect(() => {
    api.deviceKids().then(setKids, (problem) => setError((problem as Error).message));
    reloadPhotos();
  }, []);

  async function pick(kid: Kid) {
    setPicking(kid.id);
    setError("");
    try {
      const { kid: chosen } = await api.pickKid(kid.id);
      setDevice({ familyIpad: true, kid: chosen });
      router.replace("/kid");
    } catch (problem) {
      setError((problem as Error).message);
      setPicking("");
    }
  }

  return (
    <ScrollView style={{ backgroundColor: colors.cream }} contentContainerStyle={s.page}>
      <View style={s.brand}>
        <DoorwayIcon size={30} />
        <Text style={s.brandName}>{brand(familyName)}</Text>
      </View>
      <Text style={s.title}>Who's using?</Text>
      <ErrorText>{error}</ErrorText>
      {kids === null && !error ? <ActivityIndicator color={colors.red} /> : null}
      {kids && !kids.length ? (
        <Text style={s.empty}>No kids added yet. A grown-up can add them in Me → Family.</Text>
      ) : null}
      <View style={s.grid}>
        {(kids ?? []).map((k) => (
          <Pressable key={k.id} accessibilityRole="button" aria-label={`I'm ${k.name}`} onPress={() => pick(k)} disabled={Boolean(picking)} style={({ pressed }) => [s.kid, pressed && { transform: [{ scale: 0.97 }] }]}>
            <Avatar name={k.name} size={size} colour={k.colour} photoKey={`person:${k.id}`} />
            <Text style={s.kidName}>{k.name}</Text>
            {picking === k.id ? <ActivityIndicator color={colors.red} /> : <Text style={s.kidClass}>{k.class_name ? `Class ${k.class_name}` : " "}</Text>}
          </Pressable>
        ))}
      </View>
      <Pressable accessibilityRole="link" onPress={() => router.push("/sign-in")} style={{ paddingTop: 24 }}>
        <Text style={s.grownUp}>Grown-up sign in</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 24 },
  brand: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandName: { fontFamily: font.bold, fontSize: 20, color: colors.ink },
  title: { fontFamily: font.heavy, fontSize: 44, letterSpacing: -1.2, color: colors.ink },
  empty: { fontFamily: font.regular, fontSize: 17, color: colors.meta, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 40 },
  kid: { alignItems: "center", gap: 10, padding: 8 },
  kidName: { fontFamily: font.heavy, fontSize: 24, color: colors.ink },
  kidClass: { fontFamily: font.regular, fontSize: 15, color: colors.meta },
  grownUp: { fontFamily: font.semibold, fontSize: 15, color: colors.meta, textDecorationLine: "underline" },
});
