// Installing Buddy as an app from the web. Two places offer it:
// - InstallBanner: a strip at the top for a signed-in grown-up, until they install or close it.
// - InstallRow: "Get Buddy as an app" in Me, always there (unless Buddy is already open as an app),
//   so closing the strip never loses the way to install.
// The phone apps never show either.
//
// What the button can do depends on the browser:
// - Chrome, Edge, Samsung Internet (Android, Windows, Mac, ChromeOS): one tap opens the browser's
//   own "Install app" box, and Buddy is installed as a real app (its own icon and window).
//   Chrome only allows that once someone has used the site a little; until then (or if it was
//   turned down), we point to the browser menu instead.
// - iPhone and iPad: Apple lets no website install itself, so we show the taps to do it
//   (Share, then "Add to Home Screen"). It still opens as an app, full screen, not a browser tab.
// - Safari on a Mac: File, then "Add to Dock".
// - Anything else (like Firefox on a computer) can't install web apps: the strip stays hidden and
//   Me says which browser to use.
import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { colors, font } from "./theme";
import { styles } from "./ui";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Way = "prompt" | "ios" | "mac-safari" | "menu" | "other";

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

const holder = () => window as { __installPrompt?: InstallPrompt };

function currentWay(): Way {
  if (holder().__installPrompt) return "prompt";
  const ua = navigator.userAgent;
  // iPadOS says it is a Mac; a touch screen gives it away.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Firefox|FxiOS/.test(ua)) return "other";
  if (/Chrome|Chromium|Edg|SamsungBrowser/.test(ua)) return "menu";
  if (/Macintosh/.test(ua) && /Safari/.test(ua)) return "mac-safari";
  return "other";
}

const onComputer = () => !/Android|iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

function stepsFor(way: Way) {
  switch (way) {
    case "ios":
      return "Tap the Share button (the square with an arrow, at the bottom or top of Safari), then “Add to Home Screen”, then “Add”.";
    case "mac-safari":
      return "In Safari's menu bar, choose File → “Add to Dock”, then “Add”.";
    case "menu":
      return onComputer()
        ? "Click the install icon at the right end of the address bar, or open the browser menu (⋮) and choose “Install Buddy” (in Chrome it may be under “Cast, save and share”)."
        : "Open the browser menu (⋮) and tap “Install app” or “Add to Home screen”, then “Install”.";
    case "other":
      return "This browser can't install apps. Open Buddy in Chrome, Edge or Safari, then come back here.";
    default:
      return "";
  }
}

/** How Buddy can be installed here, or null when it can't (or already is an app, or not on the web). */
function useInstall() {
  const [way, setWay] = useState<Way | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web" || alreadyAnApp()) return;
    const check = () => setWay(currentWay());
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

  /** Opens the browser's install box. True when Buddy got installed; false when there's no box to open. */
  const prompt = async () => {
    const waiting = holder().__installPrompt;
    if (!waiting) return false;
    await waiting.prompt();
    const { outcome } = await waiting.userChoice;
    // The browser's box can only be opened once.
    holder().__installPrompt = undefined;
    if (outcome === "accepted") {
      remember();
      setWay(null);
      return true;
    }
    setWay(currentWay());
    return false;
  };

  return { way, prompt };
}

export function InstallBanner() {
  const { way, prompt } = useInstall();
  const [closed, setClosed] = useState(() => Platform.OS !== "web" || remembered());
  const [steps, setSteps] = useState(false);

  // The strip only offers what's quick: the browser's box, or Apple's two taps.
  if (closed || !way || way === "menu" || way === "other") return null;

  const close = () => {
    remember();
    setClosed(true);
  };

  return (
    <View style={{ backgroundColor: colors.ink, paddingHorizontal: 16, paddingVertical: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Ionicons name="download-outline" size={20} color="#fff" />
        <Text style={{ flex: 1, color: "#fff", fontFamily: font.medium, fontSize: 14, lineHeight: 19 }}>
          Get Buddy as an app on this {onComputer() ? "computer" : "phone"}.
        </Text>
        <Pressable
          onPress={async () => {
            if (way === "prompt") {
              if (await prompt()) setClosed(true);
            } else setSteps((s) => !s);
          }}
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
          {stepsFor(way)} Closing this is fine: the steps are also in Me.
        </Text>
      )}
    </View>
  );
}

/** "Get Buddy as an app" in Me: installs straight away where the browser allows it, otherwise shows the steps. */
export function InstallRow() {
  const { way, prompt } = useInstall();
  const [open, setOpen] = useState(false);
  if (!way) return null;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        onPress={async () => {
          if (way === "prompt" && (await prompt())) return;
          setOpen((o) => !o);
        }}
        style={styles.row}
      >
        <Text style={[styles.rowText, { flex: 1 }]}>Get Buddy as an app</Text>
        <Text style={styles.chevron}>{way === "prompt" ? "›" : open ? "⌄" : "›"}</Text>
      </Pressable>
      {open && way !== "prompt" && <Text style={[styles.rowMeta, { paddingVertical: 10 }]}>{stepsFor(way)}</Text>}
    </View>
  );
}
