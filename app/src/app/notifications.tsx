// Notifications: turn them on for this device, choose what to hear about, and set quiet hours.
// The choices are the same on all your devices; turning on is per device.
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { api, type NotifyPrefs } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { blocked, checkThisDevice, current, support, turnOff, turnOn } from "@/lib/notifications";
import { colors } from "@/lib/theme";
import { Button, ErrorText, Field, Page, SectionHeading, styles } from "@/lib/ui";

const KINDS: { key: keyof Omit<NotifyPrefs, "quiet" | "tz">; title: string; detail: string }[] = [
  { key: "chats", title: "Buddy's replies and questions", detail: "When Buddy answers after you've left, or needs a Yes or No" },
  { key: "reminders", title: "Reminders", detail: "Ones you asked for, ones for everyone, and the morning list" },
  { key: "events", title: "Birthdays and events", detail: "Birthdays, anniversaries, and what's on the calendar" },
  { key: "papers", title: "Family papers", detail: "When a passport or insurance is about to run out" },
  { key: "lists", title: "Lists", detail: "When someone adds to a list you share" },
];

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function Toggle({ title, detail, value, onChange }: { title: string; detail?: string; value: boolean; onChange: (on: boolean) => void }) {
  return (
    <View style={[styles.row, { gap: 12 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowText}>{title}</Text>
        {detail ? <Text style={styles.rowMeta}>{detail}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.red, false: colors.line }} aria-label={title} />
    </View>
  );
}

export default function Notifications() {
  const can = support();
  const [key, setKey] = useState("");
  const [prefs, setPrefs] = useState<NotifyPrefs | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [from, setFrom] = useState("22:00");
  const [to, setTo] = useState("07:00");

  const load = useCallback(async () => {
    try {
      // If notifications are on in this browser, make sure they're for whoever is signed in now.
      await checkThisDevice();
      const got = await api.notifications();
      setKey(got.key);
      setPrefs(got.prefs);
      if (got.prefs.quiet) {
        setFrom(got.prefs.quiet.from);
        setTo(got.prefs.quiet.to);
      }
      setOn(Boolean(await current().catch(() => null)));
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function save(next: NotifyPrefs) {
    setPrefs(next);
    setError("");
    try {
      setPrefs(await api.saveNotifyPrefs(next));
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  async function switchDevice(want: boolean) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      if (want) {
        const yes = await turnOn(key);
        if (!yes) setError("Your browser said no. To allow them, change it in the browser's settings for this site, then try again.");
        setOn(yes);
      } else {
        await turnOff();
        setOn(false);
      }
    } catch (problem) {
      setError("Couldn't turn notifications on here. In a private or incognito window they don't work: open Buddy in a normal window and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 22 }} keyboardShouldPersistTaps="handled">
        <BackLink label="Me" fallback="/me" />
        <Text style={styles.title}>Notifications</Text>

        {can === "no" ? (
          <Text style={styles.rowText}>
            This browser can't show notifications. Use Chrome, Edge, Firefox or Safari, or open Buddy from your home screen.
          </Text>
        ) : can === "install-first" ? (
          <View style={s.box}>
            <Text style={styles.rowText}>On iPhone and iPad, Buddy needs to be on your home screen first:</Text>
            <Text style={styles.rowMeta}>1. Tap the Share button in Safari.</Text>
            <Text style={styles.rowMeta}>2. Choose "Add to Home Screen".</Text>
            <Text style={styles.rowMeta}>3. Open Buddy from the home screen and come back here.</Text>
          </View>
        ) : !prefs ? (
          error ? <ErrorText>{error}</ErrorText> : <ActivityIndicator color={colors.red} />
        ) : (
          <>
            <View style={{ gap: 4 }}>
              <SectionHeading>This device</SectionHeading>
              <Toggle
                title="Notifications on this device"
                detail={blocked() ? "Blocked in this browser's settings" : on ? "On" : "Off"}
                value={on}
                onChange={(want) => !busy && switchDevice(want)}
              />
              {on ? (
                <View style={{ paddingTop: 10 }}>
                  <Button
                    title="Send me a test"
                    kind="quiet"
                    onPress={async () => {
                      setNote("");
                      await api.testNotification().then(() => setNote("Sent. It should appear in a few seconds.")).catch((p) => setError((p as Error).message));
                    }}
                  />
                </View>
              ) : null}
              {note ? <Text style={styles.rowMeta}>{note}</Text> : null}
              <ErrorText>{error}</ErrorText>
            </View>

            <View style={{ gap: 4 }}>
              <SectionHeading>Tell me about</SectionHeading>
              {KINDS.map((k) => (
                <Toggle key={k.key} title={k.title} detail={k.detail} value={prefs[k.key]} onChange={(v) => save({ ...prefs, [k.key]: v })} />
              ))}
            </View>

            <View style={{ gap: 4 }}>
              <SectionHeading>Quiet hours</SectionHeading>
              <Toggle
                title="Hold notifications at night"
                detail="On this device's clock. They arrive when quiet hours end. Reminders you set for a time, Buddy's replies to you, and things about to start still come."
                value={Boolean(prefs.quiet)}
                onChange={(v) => save({ ...prefs, quiet: v ? { from, to } : null })}
              />
              {prefs.quiet ? (
                <View style={{ flexDirection: "row", gap: 12, paddingTop: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Field
                      label="From"
                      value={from}
                      onChangeText={setFrom}
                      placeholder="22:00"
                      onBlur={() => TIME.test(from) && from !== to && save({ ...prefs, quiet: { from, to } })}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field
                      label="Until"
                      value={to}
                      onChangeText={setTo}
                      placeholder="07:00"
                      onBlur={() => TIME.test(to) && from !== to && save({ ...prefs, quiet: { from, to } })}
                    />
                  </View>
                </View>
              ) : null}
              {prefs.quiet && (!TIME.test(from) || !TIME.test(to)) ? <ErrorText>Write times like 22:00 or 07:30.</ErrorText> : null}
            </View>
          </>
        )}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  box: { gap: 8, padding: 16, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16 },
});
