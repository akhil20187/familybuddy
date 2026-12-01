// Phone calendar: put the family calendar on your own phone (iPhone, Google Calendar, Outlook).
// Each grown-up has their own private link to the same family calendar (server/src/calendarLinks.ts).
// It only goes one way: what's added in Family Buddy shows up on the phone.
// The admin also sees everyone's links, can cancel one, and decides whether everyone's phones show
// places and addresses, and notes and class links (two separate switches).
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { api, type CalendarLinkInfo, type CalendarLinkUse } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

type AppKey = "apple" | "google" | "outlook";

const STEPS: Record<AppKey, { title: string; icon: string; button: string; steps: string[] }> = {
  apple: {
    title: "iPhone, iPad or Mac",
    icon: "logo-apple",
    button: "Add to Apple Calendar",
    steps: [
      "Tap Add to Apple Calendar, then Subscribe.",
      "If nothing opens: copy the link, then Settings → Calendar → Accounts → Add Account → Other → Add Subscribed Calendar, and paste it.",
      "To see changes sooner: Settings → Calendar → Accounts → Fetch New Data, and pick a shorter time.",
    ],
  },
  google: {
    title: "Google Calendar (Android)",
    icon: "logo-google",
    button: "Add to Google Calendar",
    steps: [
      "Best done once on a computer: tap Add to Google Calendar and confirm.",
      "Or copy the link, open calendar.google.com, then Other calendars + → From URL, and paste it.",
      "It then shows on your phone too. Google checks for changes every few hours.",
    ],
  },
  outlook: {
    title: "Outlook",
    icon: "mail-outline",
    button: "Copy link for Outlook",
    steps: [
      "Copy the link.",
      "In Outlook on the web: Calendar → Add calendar → Subscribe from web, paste it and give it a name.",
    ],
  },
};

/** "just now", "10 min ago", "3 h ago", "2 days ago". */
function ago(stamp: string | null) {
  if (!stamp) return "not used yet";
  const minutes = Math.max(0, Math.round((Date.now() - new Date(stamp).getTime()) / 60_000));
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export default function PhoneCalendar() {
  const { me } = useSession();
  const isAdmin = me?.role === "admin";
  const [info, setInfo] = useState<CalendarLinkInfo | null>(null);
  const [everyone, setEveryone] = useState<CalendarLinkUse[]>([]);
  const [open, setOpen] = useState<AppKey | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState<"" | "replace" | "off" | string>("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setInfo(await api.calendarLink());
      if (isAdmin) setEveryone(await api.calendarLinks());
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [isAdmin]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      await load();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
      setSure("");
    }
  };

  const link = info?.link ?? null;
  const copy = async () => {
    if (!link) return;
    await Clipboard.setStringAsync(link.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  const add = (key: AppKey) => {
    setOpen(key);
    if (!link) return;
    if (key === "apple") Linking.openURL(link.webcal).catch(() => setError("Couldn't open Calendar. Copy the link and follow the steps below."));
    if (key === "google") Linking.openURL(link.google).catch(() => setError("Couldn't open Google Calendar. Copy the link and follow the steps below."));
    if (key === "outlook") copy();
  };

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 32, gap: 18 }}>
        <BackLink label="Calendar" fallback="/calendar" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Phone calendar</Text>
          <Text style={styles.body}>
            See the family calendar in your phone's own calendar app, next to your other calendars. What's added here shows up there by itself.
          </Text>
        </View>

        <ErrorText>{error}</ErrorText>
        {info === null && !error ? <ActivityIndicator color={colors.red} /> : null}

        {info && !info.reachable ? (
          <View style={s.warn}>
            <Ionicons name="warning-outline" size={18} color={colors.redDark} />
            <Text style={s.warnText}>
              Phones can only use this link when Family Buddy is on the internet (on Railway, say). It won't work while it only runs at home.
            </Text>
          </View>
        ) : null}

        {info && !link ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.body}>You get your own private link. Don't share it: anyone with it can see the family calendar.</Text>
            <Button title="Get my calendar link" busy={busy} onPress={() => run(() => api.newCalendarLink())} />
          </View>
        ) : null}

        {link ? (
          <>
            <View style={{ gap: 0 }}>
              {(Object.keys(STEPS) as AppKey[]).map((key) => {
                const app = STEPS[key];
                const shown = open === key;
                return (
                  <View key={key} style={s.appBlock}>
                    <Pressable accessibilityRole="button" aria-expanded={shown} onPress={() => setOpen(shown ? null : key)} style={s.appHead}>
                      <View style={s.appIcon}>
                        <Ionicons name={app.icon as "add"} size={20} color={colors.ink} />
                      </View>
                      <Text style={[styles.rowText, { flex: 1, fontFamily: font.semibold }]}>{app.title}</Text>
                      <Ionicons name={shown ? "chevron-up" : "chevron-down"} size={18} color={colors.faint} />
                    </Pressable>
                    {shown ? (
                      <View style={{ gap: 10, paddingBottom: 14 }}>
                        <Button title={key === "outlook" && copied ? "Copied ✓" : app.button} onPress={() => add(key)} />
                        {app.steps.map((step, i) => (
                          <View key={i} style={{ flexDirection: "row", gap: 8 }}>
                            <Text style={s.stepNum}>{i + 1}</Text>
                            <Text style={[styles.rowMeta, { flex: 1 }]}>{step}</Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>

            <View style={{ gap: 4 }}>
              <SectionHeading>Your link</SectionHeading>
              <Text style={styles.rowMeta}>
                {link.lastApp ? `Last checked by ${link.lastApp}, ${ago(link.lastUsedAt)}.` : "No calendar app has used it yet."}
              </Text>
              <Button title={copied ? "Copied ✓" : "Copy link"} kind="outline" onPress={copy} />
              <Button
                title={sure === "replace" ? "Tap again: your phone will need the new link" : "Replace my link"}
                kind="quiet"
                busy={busy && sure === "replace"}
                onPress={() => (sure === "replace" ? run(() => api.newCalendarLink()) : setSure("replace"))}
              />
              <Button
                title={sure === "off" ? "Tap again to turn it off" : "Turn my link off"}
                kind="quiet"
                busy={busy && sure === "off"}
                onPress={() => (sure === "off" ? run(() => api.removeCalendarLink()) : setSure("off"))}
              />
            </View>
          </>
        ) : null}

        {info ? (
          <View style={{ gap: 6 }}>
            <SectionHeading>What phones see</SectionHeading>
            <Text style={styles.rowMeta}>
              Every family event, school event, birthday and anniversary, from the last 3 months to a year ahead, with who it's for ("Aarav · Swim class").
              Private events show only as "Busy".{" "}
              {info.places ? "Places and addresses are shown" : "Places and addresses are left out"}
              {info.notes ? "; notes and class links are shown." : "; notes and class links are left out."}
            </Text>
          </View>
        ) : null}

        {isAdmin && info ? (
          <View style={{ gap: 4 }}>
            <SectionHeading>For the admin</SectionHeading>
            {([
              { key: "places", title: "Show places and addresses", sub: "On everyone's phones: \"12 Park Road\" with the event, so the map opens from it." },
              { key: "notes", title: "Show notes and class links", sub: "What to bring, and the link for online classes." },
            ] as const).map((o) => (
              <View key={o.key} style={styles.row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowText}>{o.title}</Text>
                  <Text style={styles.rowMeta}>{o.sub}</Text>
                </View>
                <Switch
                  value={info[o.key]}
                  onValueChange={(on) => run(() => api.setCalendarShown({ [o.key]: on }))}
                  trackColor={{ true: colors.red, false: colors.line }}
                  aria-label={o.title}
                />
              </View>
            ))}
            <Text style={styles.rowMeta}>
              Off is safer: if a link ever gets out, whoever has it won't see where the children will be. Private events never show either.
            </Text>
            <Text style={[styles.rowText, { paddingTop: 12, fontFamily: font.semibold }]}>Family calendar links</Text>
            {everyone.length ? null : <Text style={styles.rowMeta}>Nobody has a link yet.</Text>}
            {everyone.map((l) => (
              <View key={l.userId} style={styles.row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowText}>{l.userId === me?.id ? `${l.name} (you)` : l.name}</Text>
                  <Text style={styles.rowMeta}>
                    {l.lastApp ? `${l.apps.join(", ")} · last checked ${ago(l.lastUsedAt)}` : "Not used yet"}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => (sure === l.userId ? run(() => api.cancelCalendarLink(l.userId)) : setSure(l.userId))}
                  hitSlop={8}
                >
                  <Text style={styles.link}>{sure === l.userId ? "Tap to cancel" : "Cancel"}</Text>
                </Pressable>
              </View>
            ))}
            <Text style={[styles.rowMeta, { paddingTop: 6 }]}>
              A cancelled link stops updating at once. You'll get a note if a link is used by a new calendar app, or checked far more often than usual.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  warn: { flexDirection: "row", gap: 8, backgroundColor: colors.fill, borderRadius: 12, padding: 12 },
  warnText: { flex: 1, fontFamily: font.medium, fontSize: 14, color: colors.redDark, lineHeight: 20 },
  appBlock: { borderBottomWidth: 1, borderBottomColor: colors.line },
  appHead: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 8 },
  appIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  stepNum: { fontFamily: font.bold, fontSize: 14, color: colors.soft, width: 16 },
});
