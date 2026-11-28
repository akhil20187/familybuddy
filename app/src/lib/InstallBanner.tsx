// "Install Buddy" — a strip at the top of the web app, shown to a signed-in grown-up until they
// install Buddy as an app or close the strip. Web only; the phone apps never show it.
//
// What the button can do depends on the browser:
// - Chrome, Edge, Samsung Internet (Android, Windows, Mac, ChromeOS): one tap opens the browser's
//   own "Install app" box, and Buddy is installed as a real app (its own icon and window).
// - iPhone and iPad: Apple lets no website install itself, so we show the two taps to do it
//   (Share, then "Add to Home Screen"). It still opens as an app, full screen, not a browser tab.
// - Safari on a Mac: File, then "Add to Dock".
// - Anything else (like Firefox on a computer) can't install web apps, so the strip stays hidden.
import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { colors, font } from "./theme";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Way = "prompt" | "ios" | "mac-safari" | null;

const DONE_KEY = "buddy.install.done";

function remembered() {
  try {
    return localStorage.getItem(DONE_KEY) === "1";
  } catch {
    return false;
  }
}
function remember() {
  try {
    localStorage.setItem(DONE_KEY, "1");
  } catch {}
}

function alreadyAnApp() {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

function waitingPrompt(): InstallPrompt | undefined {
  return (window as { __installPrompt?: InstallPrompt }).__installPrompt;
}

function wayWithoutPrompt(): Way {
  const ua = navigator.userAgent;
  // iPadOS says it is a Mac; a touch screen gives it away.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return "ios";
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(ua);
  if (/Macintosh/.test(ua) && safari) return "mac-safari";
  return null;
}

export function InstallBanner() {
  const [way, setWay] = useState<Way>(null);
  const [steps, setSteps] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "web" || alreadyAnApp() || remembered()) return;
    const check = () => setWay(waitingPrompt() ? "prompt" : wayWithoutPrompt());
    const installed = () => {
      remember();
      setWay(null);
    };
    check();
    window.addEventListener("buddy-installable", check);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("buddy-installable", check);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);

  if (!way) return null;

  const close = () => {
    remember();
    setWay(null);
  };

  const install = async () => {
    const prompt = waitingPrompt();
    if (way === "prompt" && prompt) {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      (window as { __installPrompt?: InstallPrompt }).__installPrompt = undefined;
      if (outcome === "accepted") close();
      else setWay(wayWithoutPrompt());
      return;
    }
    setSteps((s) => !s);
  };

  return (
    <View style={{ backgroundColor: colors.ink, paddingHorizontal: 16, paddingVertical: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Ionicons name="download-outline" size={20} color="#fff" />
        <Text style={{ flex: 1, color: "#fff", fontFamily: font.medium, fontSize: 14, lineHeight: 19 }}>
          Get Buddy as an app on this {way === "mac-safari" || (way === "prompt" && !/Android/.test(navigator.userAgent)) ? "computer" : "phone"}.
        </Text>
        <Pressable
          onPress={install}
          accessibilityRole="button"
          style={{ backgroundColor: colors.red, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}
        >
          <Text style={{ color: "#fff", fontFamily: font.semibold, fontSize: 14 }}>{way === "prompt" ? "Install" : "How?"}</Text>
        </Pressable>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Not now" hitSlop={10}>
          <Ionicons name="close" size={20} color="#fff" />
        </Pressable>
      </View>
      {steps && (
        <Text style={{ color: "#fff", fontFamily: font.regular, fontSize: 14, lineHeight: 20, marginTop: 8, marginLeft: 32 }}>
          {way === "ios"
            ? "Tap the Share button (the square with an arrow, at the bottom or top of Safari), then “Add to Home Screen”, then “Add”."
            : "In Safari's menu bar, choose File → “Add to Dock”, then “Add”."}
        </Text>
      )}
    </View>
  );
}
