// The frame around every screen: fonts, who is using the app, and where each of them goes.
import { Onest_400Regular, Onest_500Medium, Onest_600SemiBold, Onest_700Bold, Onest_800ExtraBold } from "@expo-google-fonts/onest";
import { Gabarito_700Bold, Gabarito_800ExtraBold } from "@expo-google-fonts/gabarito";
import { useFonts } from "expo-font";
import { Redirect, Stack, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { checkThisDevice } from "@/lib/notifications";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { InstallBanner } from "@/lib/InstallBanner";
import { SessionProvider, useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

function Guard() {
  const { me, device, loading } = useSession();
  const [first] = useSegments();
  const open = first === "sign-in" || first === "join" || first === "setup" || first === "reset";
  // A grown-up opened the app: this device's time zone, and its notifications, are theirs.
  useEffect(() => {
    if (me) checkThisDevice();
  }, [me?.id]);
  const kidArea = first === "kid" || first === "who";
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.cream }}>
        <ActivityIndicator color={colors.red} />
      </View>
    );
  }
  if (me) {
    // A grown-up: their own app (also when they sign in on the family iPad).
    if (first === "sign-in" || kidArea) return <Redirect href="/" />;
  } else if (device.familyIpad) {
    // The family iPad: kids pick themselves on "Who's using?", then stay in their own space.
    // "Grown-up sign in" is still open from there.
    if (device.kid && first !== "kid") return <Redirect href="/kid" />;
    if (!device.kid && first !== "who" && !open) return <Redirect href="/who" />;
  } else if (!open) {
    return <Redirect href="/sign-in" />;
  }
  const stack = <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
  // A grown-up who just signed in on the web is offered to install Buddy as an app.
  if (!me) return stack;
  return (
    <View style={{ flex: 1 }}>
      <InstallBanner />
      {stack}
    </View>
  );
}

export default function Layout() {
  const [loaded] = useFonts({ Gabarito_700Bold, Gabarito_800ExtraBold, Onest_400Regular, Onest_500Medium, Onest_600SemiBold, Onest_700Bold, Onest_800ExtraBold });
  if (!loaded) return null;
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <Guard />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
