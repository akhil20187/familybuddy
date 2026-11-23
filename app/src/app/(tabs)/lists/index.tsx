// Every list Buddy keeps for the family (design: F-Lists).
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type ListSummary } from "@/lib/api";
import { pretty } from "@/lib/pretty";
import { colors, font } from "@/lib/theme";
import { ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

/** "6 to buy", "3 to fix", "4 to do": what is left, in the list's own words. */
function summary(list: ListSummary) {
  if (list.archived) return "Archived";
  if (list.count === 0) return list.done ? "All done" : "Empty";
  const verb = list.name === "groceries" || list.name.includes("shopping") ? "buy" : list.name.includes("repair") ? "fix" : list.name.includes("call") ? "call" : list.name.includes("bill") ? "pay" : "do";
  return `${list.count} to ${verb}`;
}

export default function Lists() {
  const [lists, setLists] = useState<ListSummary[] | null>(null);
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
          { title: "Everyday · whole family", rows: (lists ?? []).filter((l) => !l.archived) },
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
                  aria-label={`${pretty(list.name)}, ${summary(list)}`}
                  onPress={() => router.push({ pathname: "/lists/[name]", params: { name: list.name } })}
                  style={styles.row}
                >
                  <Text style={[s.name, list.archived && { color: colors.meta, fontFamily: font.regular }]}>{pretty(list.name)}</Text>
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
        <Text style={s.tip}>
          {lists && lists.length === 0 ? "No lists yet. " : "Need a new list? "}
          Just ask Buddy: "make a packing list for Jaipur, 4 days, kids too".
        </Text>
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  name: { fontFamily: font.semibold, fontSize: 17, color: colors.ink },
  tip: { fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: colors.meta },
});
