// Add or change one calendar event. Opened with ?date=YYYY-MM-DD to add, ?weekly=1 to add a
// weekly class, or ?id=... to change one.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { api, type CalEvent } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { DateField, TimeField } from "@/lib/DateField";
import { today } from "@/lib/dates";
import { useFamily } from "@/lib/family";
import { useSession } from "@/lib/session";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Field, Page, SectionHeading, styles } from "@/lib/ui";

const BLANK: Partial<CalEvent> = { title: "", date: "", time: "", end_time: "", end_date: "", who: [], repeat: "", place: "", link: "", note: "", school: false, private: false };

export default function EventScreen() {
  const { id, date, weekly } = useLocalSearchParams<{ id?: string; date?: string; weekly?: string }>();
  const { me } = useSession();
  const { members } = useFamily(me?.id);
  const [event, setEvent] = useState<Partial<CalEvent>>({ ...BLANK, date: date || today(), repeat: weekly ? "weekly" : "" });
  const [loading, setLoading] = useState(Boolean(id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // To change an event, open it by its id.
  useEffect(() => {
    if (!id) return;
    api
      .event(id)
      .then((found) => setEvent({ ...BLANK, ...found }))
      .catch((p) => setError((p as Error).message))
      .finally(() => setLoading(false));
  }, [id]);

  const set = (key: keyof CalEvent, value: unknown) => setEvent((e) => ({ ...e, [key]: value }));
  const toggleWho = (name: string) =>
    set("who", (event.who ?? []).includes(name) ? (event.who ?? []).filter((w) => w !== name) : [...(event.who ?? []), name]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/calendar"));

  async function save() {
    setError("");
    if (!event.title?.trim()) return setError("Type what it is.");
    if (!event.date) return setError("Pick a date.");
    setBusy(true);
    try {
      const { id: _id, added_by: _a, source: _s, ...fields } = event as CalEvent;
      if (id) await api.changeEvent(id, fields);
      else await api.addEvent(fields);
      back();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!id) return;
    setBusy(true);
    try {
      await api.removeEvent(id);
      back();
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <Page>
        <ActivityIndicator color={colors.red} style={{ marginTop: 40 }} />
      </Page>
    );
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackLink label="Calendar" fallback="/calendar" />
        <Text style={styles.title}>{id ? "Change event" : weekly ? "New weekly class" : "New event"}</Text>

        <Field label="What" value={event.title ?? ""} onChangeText={(v) => set("title", v)} autoCapitalize="sentences" placeholder="Sports day" />

        <View style={{ gap: 6 }}>
          <Text style={styles.label}>Who it's for</Text>
          <View style={s.chips}>
            <Pressable accessibilityRole="button" aria-pressed={!(event.who ?? []).length} onPress={() => set("who", [])} style={[s.chip, !(event.who ?? []).length && s.chipOn]}>
              <Text style={[s.chipText, !(event.who ?? []).length && { color: colors.paper }]}>Whole family</Text>
            </Pressable>
            {members.map((m) => {
              const on = (event.who ?? []).includes(m.name);
              return (
                <Pressable key={m.name} accessibilityRole="button" aria-pressed={on} onPress={() => toggleWho(m.name)} style={[s.chip, on && s.chipOn]}>
                  <View style={[s.dot, { backgroundColor: m.colour }]} />
                  <Text style={[s.chipText, on && { color: colors.paper }]}>{m.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={s.pair}>
          <DateField label="Date" value={event.date ?? ""} onChange={(v) => set("date", v)} />
          <DateField label="Until (optional)" value={event.end_date ?? ""} onChange={(v) => set("end_date", v)} />
        </View>
        <View style={s.pair}>
          <TimeField label="Starts (optional)" value={event.time ?? ""} onChange={(v) => set("time", v)} />
          <TimeField label="Ends (optional)" value={event.end_time ?? ""} onChange={(v) => set("end_time", v)} />
        </View>

        <View style={s.repeat}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Every week</Text>
            <Text style={styles.rowMeta}>For classes and other weekly things</Text>
          </View>
          <Switch
            value={event.repeat === "weekly"}
            onValueChange={(on) => set("repeat", on ? "weekly" : "")}
            trackColor={{ true: colors.red, false: colors.line }}
            aria-label="Every week"
          />
        </View>

        <View style={s.repeat}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>School event</Text>
            <Text style={styles.rowMeta}>Shows on the child's School events, with a tag like Holiday or Exam</Text>
          </View>
          <Switch
            value={Boolean(event.school)}
            onValueChange={(on) => set("school", on)}
            trackColor={{ true: colors.red, false: colors.line }}
            aria-label="School event"
          />
        </View>

        <View style={s.repeat}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Keep from the kids</Text>
            <Text style={styles.rowMeta}>Hidden on the kids' iPad, e.g. a surprise</Text>
          </View>
          <Switch
            value={Boolean(event.private)}
            onValueChange={(on) => set("private", on)}
            trackColor={{ true: colors.red, false: colors.line }}
            aria-label="Keep from the kids"
          />
        </View>

        <Field label="Where (optional)" value={event.place ?? ""} onChangeText={(v) => set("place", v)} autoCapitalize="sentences" placeholder="School ground" />
        <Field label="Online link (optional)" value={event.link ?? ""} onChangeText={(v) => set("link", v)} placeholder="https://zoom.us/…" keyboardType="url" />
        <Field label="Note (optional)" value={event.note ?? ""} onChangeText={(v) => set("note", v)} autoCapitalize="sentences" placeholder="White kit, water bottle" />

        <ErrorText>{error}</ErrorText>
        <Button title={id ? "Save changes" : "Add to calendar"} onPress={save} busy={busy} />

        {id ? (
          confirmDelete ? (
            <View style={s.confirm}>
              <Text style={styles.rowText}>Delete this event{event.repeat === "weekly" ? " and every week of it" : ""}?</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Button title="Yes, delete" onPress={remove} busy={busy} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button title="Cancel" kind="outline" onPress={() => setConfirmDelete(false)} />
                </View>
              </View>
            </View>
          ) : (
            <Button title="Delete event" kind="outline" onPress={() => setConfirmDelete(true)} />
          )
        ) : null}
        {event.added_by ? <SectionHeading>Added by {event.added_by}{event.source === "upload" ? " from an upload" : event.source === "chat" ? " through Buddy" : ""}</SectionHeading> : null}
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 36,
    borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pair: { flexDirection: "row", gap: 10 },
  repeat: { flexDirection: "row", alignItems: "center", gap: 12 },
  confirm: { gap: 12, padding: 14, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 12 },
});
