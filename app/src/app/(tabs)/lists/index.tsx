// Every list Buddy keeps for the family, with how many things are on each.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type ListSummary } from "@/lib/api";
import { colors, font } from "@/lib/theme";
import { ErrorText, Page, styles } from "@/lib/ui";

import { pretty } from "@/lib/pretty";

export default function Lists() {
  const [lists, setLists] = useState<ListSummary[] | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setLists(await api.lists());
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
        contentContainerStyle={{ paddingVertical: 20, gap: 18 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        <View style={{ gap: 4 }}>
          <Text style={styles.title}>Lists</Text>
          <Text style={styles.body}>Shared with the whole family</Text>
        </View>
        <ErrorText>{error}</ErrorText>
        {lists === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {lists && lists.length > 0 && (
          <View style={s.card}>
            {lists.map((list, i) => (
              <Pressable
                key={list.name}
                accessibilityRole="link"
                onPress={() => router.push({ pathname: "/list/[name]", params: { name: list.name } })}
                style={[s.row, i > 0 && s.divider]}
              >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.name}>{pretty(list.name)}</Text>
                    <Text style={s.count}>{list.count === 0 ? "Nothing on it" : `${list.count} ${list.count === 1 ? "thing" : "things"}`}</Text>
                  </View>
                  <Text style={s.chevron}>›</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Text style={s.tip}>
          {lists && lists.length === 0 ? "No lists yet. " : "Need a new list? "}
          Just ask Buddy in Chat, for example: "make a packing list for Jaipur, 4 days, kids too".
        </Text>
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  name: { fontFamily: font.semibold, fontSize: 17, color: colors.ink },
  count: { fontFamily: font.regular, fontSize: 14, color: colors.soft },
  chevron: { fontFamily: font.semibold, fontSize: 24, color: colors.soft },
  tip: { fontFamily: font.regular, fontSize: 15, lineHeight: 22, color: colors.soft },
});
