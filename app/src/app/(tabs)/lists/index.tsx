// Every list Buddy keeps for the family (design: F-Lists).
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { api, type ListSummary } from "@/lib/api";
import { useSession } from "@/lib/session";
import { pretty } from "@/lib/pretty";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, Field, Page, SectionHeading, styles } from "@/lib/ui";

/** "6 to buy", "3 to fix", "4 to do": what is left, in the list's own words. */
function summary(list: ListSummary) {
  if (list.archived) return "Archived";
  if (list.count === 0) return list.done ? "All done" : "Empty";
  const verb = list.name === "groceries" || list.name.includes("shopping") ? "buy" : list.name.includes("repair") ? "fix" : list.name.includes("call") ? "call" : list.name.includes("bill") ? "pay" : "do";
  return `${list.count} to ${verb}`;
}

export default function Lists() {
  const { me } = useSession();
  const [lists, setLists] = useState<ListSummary[] | null>(null);
  // A new list made here: its name, the first thing on it, and whether it's just for me.
  const [making, setMaking] = useState(false);
  const [newName, setNewName] = useState("");
  const [firstItem, setFirstItem] = useState("");
  const [justMe, setJustMe] = useState(false);
  const [newError, setNewError] = useState("");
  const [saving, setSaving] = useState(false);
  const [papers, setPapers] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setLists(await api.lists());
      api.papers().then((p) => setPapers(p.length), () => {});
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, []);

  // Fresh every time the tab is opened, since Buddy may have changed a list in chat.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <Page>
      <ScrollView
        contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 20 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        <Text style={styles.title}>Lists</Text>
        <ErrorText>{error}</ErrorText>
        {lists === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {[
          { title: "Everyday · whole family", rows: (lists ?? []).filter((l) => !l.archived && (l.shared ?? "family") === "family") },
          { title: "Shared · with some of us", rows: (lists ?? []).filter((l) => !l.archived && l.shared === "people") },
          { title: "Just me · nobody else sees these", rows: (lists ?? []).filter((l) => !l.archived && l.shared === "me") },
          { title: "Archived · finished lists", rows: (lists ?? []).filter((l) => l.archived) },
        ].map(({ title, rows }) =>
          rows.length > 0 && (
          <View key={title} style={{ gap: 4 }}>
            <SectionHeading>{title}</SectionHeading>
            <View>
              {rows.map((list) => (
                <Pressable
                  key={list.name}
                  accessibilityRole="link"
                  aria-label={`${pretty(list.label ?? list.name)}, ${summary(list)}`}
                  onPress={() => router.push({ pathname: "/lists/[name]", params: { name: list.name } })}
                  style={styles.row}
                >
                  <Text style={[s.name, list.archived && { color: colors.meta, fontFamily: font.regular }]}>{pretty(list.label ?? list.name)}</Text>
                  <Text style={[styles.rowMeta, { marginLeft: "auto" }]}>{summary(list)}</Text>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              ))}
            </View>
          </View>
          ),
        )}
        <View style={{ gap: 4 }}>
          <SectionHeading>Grown-ups only · kids can't see these</SectionHeading>
          <Pressable accessibilityRole="link" onPress={() => router.push("/lists/papers")} style={styles.row}>
            <Text style={s.name}>Family papers</Text>
            <Text style={[styles.rowMeta, { marginLeft: "auto" }]}>{papers === null ? "" : papers === 1 ? "1 paper" : `${papers} papers`}</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        </View>
        {making ? (
          <View style={s.newBox}>
            <Field label="List name" value={newName} onChangeText={setNewName} autoCapitalize="sentences" placeholder="Gift ideas" />
            <Field label="First thing on it" value={firstItem} onChangeText={setFirstItem} autoCapitalize="sentences" placeholder="Watch for Dad" />
            <View style={[styles.row, { gap: 12 }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowText}>Just for me</Text>
                <Text style={styles.rowMeta}>Nobody else sees it. You can share it later.</Text>
              </View>
              <Switch value={justMe} onValueChange={setJustMe} trackColor={{ true: colors.red, false: colors.line }} aria-label="Just for me" />
            </View>
            <ErrorText>{newError}</ErrorText>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title="Make list"
                  busy={saving}
                  onPress={async () => {
                    const listName = newName.trim().toLowerCase();
                    if (!listName) return setNewError("Give the list a name.");
                    if (!firstItem.trim()) return setNewError("Add the first thing on it.");
                    if ((lists ?? []).some((l) => (l.label ?? l.name) === listName)) return setNewError("There's already a list with that name.");
                    setSaving(true);
                    setNewError("");
                    try {
                      const made = await api.addToList(listName, firstItem.trim(), justMe);
                      setMaking(false);
                      setNewName("");
                      setFirstItem("");
                      setJustMe(false);
                      router.push({ pathname: "/lists/[name]", params: { name: made?.list ?? listName } });
                    } catch (problem) {
                      setNewError((problem as Error).message);
                    } finally {
                      setSaving(false);
                    }
                  }}
                />
              </View>
              <View style={{ flex: 1 }}><Button title="Cancel" kind="outline" onPress={() => setMaking(false)} /></View>
            </View>
          </View>
        ) : me ? (
          <Pressable accessibilityRole="button" onPress={() => setMaking(true)}>
            <Text style={s.newLink}>+ New list</Text>
          </Pressable>
        ) : null}
        <Text style={s.tip}>
          {lists && lists.length === 0 ? "No lists yet. " : "Or "}
          just ask Buddy: "make a packing list for Jaipur, 4 days, kids too", or "start a private list of gift ideas".
        </Text>
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  name: { fontFamily: font.semibold, fontSize: 17, color: colors.ink },
  tip: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: colors.meta },
  newBox: { gap: 12, padding: 14, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 12 },
  newLink: { fontFamily: font.semibold, fontSize: 15, color: colors.redText },
});
