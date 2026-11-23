// One list (Groceries, Repairs, ...): add things, see who added them, tick them off.
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type ListItem } from "@/lib/api";
import { colors, font } from "@/lib/theme";
import { ErrorText, Page, styles } from "@/lib/ui";
import { pretty } from "@/lib/pretty";

function when(added: string | null) {
  if (!added) return "";
  const days = Math.round((Date.now() - new Date(added + "T12:00:00").getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(added).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function detail(item: ListItem) {
  const extras = Object.entries(item.fields ?? {}).map(([k, v]) => (k === "quantity" ? v : `${k}: ${v}`));
  return extras.join(" · ");
}

export default function OneList() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ticking, setTicking] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems((await api.list(name)).items);
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [name]);

  useEffect(() => {
    load();
  }, [load]);

  async function add() {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.addToList(name, text);
      setDraft("");
      await load();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function tick(item: string) {
    setTicking(item);
    setError("");
    try {
      await api.tickOff(name, item);
      setItems((now) => now?.filter((i) => i.name !== item) ?? null);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setTicking(null);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingVertical: 20, gap: 18 }} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityRole="link" onPress={() => (router.canGoBack() ? router.back() : router.replace("/lists"))}>
          <Text style={styles.quietText}>‹ Lists</Text>
        </Pressable>
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
            <Text style={styles.title}>{pretty(name ?? "")}</Text>
            {items ? <Text style={s.badge}>{items.length}</Text> : null}
          </View>
          <Text style={styles.body}>Shared with the whole family</Text>
        </View>

        <View style={s.addRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={`Add to ${name}`}
            placeholderTextColor="#9C978D"
            style={s.addInput}
            aria-label={`Add to ${name}`}
            onSubmitEditing={add}
            returnKeyType="done"
          />
          <Pressable accessibilityRole="button" aria-label="Add" onPress={add} style={[s.addButton, (!draft.trim() || busy) && { opacity: 0.4 }]}>
            {busy ? <ActivityIndicator color={colors.cream} /> : <Ionicons name="add" size={24} color={colors.cream} />}
          </Pressable>
        </View>
        <ErrorText>{error}</ErrorText>

        {items === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {items && items.length === 0 ? <Text style={styles.body}>Nothing on this list. Add something above, or ask Buddy.</Text> : null}
        {items && items.length > 0 && (
          <View style={s.card}>
            {items.map((item, i) => (
              <View key={item.name} style={[s.row, i > 0 && s.divider]}>
                <Pressable
                  accessibilityRole="checkbox"
                  aria-label={`Tick off ${item.name}`}
                  onPress={() => tick(item.name)}
                  style={s.tick}
                  hitSlop={8}
                >
                  {ticking === item.name ? <Ionicons name="checkmark" size={16} color={colors.red} /> : null}
                </Pressable>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.item}>
                    {pretty(item.name)}
                    {detail(item) ? <Text style={s.extra}>{"  " + detail(item)}</Text> : null}
                  </Text>
                  {item.due ? <Text style={s.due}>Due {item.due}</Text> : null}
                </View>
                <Text style={s.meta}>{[item.by, when(item.added)].filter(Boolean).join(" · ")}</Text>
              </View>
            ))}
          </View>
        )}
        <Text style={s.tip}>Tick something to take it off the list.</Text>
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  badge: { fontFamily: font.semibold, fontSize: 18, color: colors.red },
  addRow: { flexDirection: "row", gap: 8 },
  addInput: {
    flex: 1, fontFamily: font.regular, fontSize: 17, color: colors.ink, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
  },
  addButton: { backgroundColor: colors.red, borderRadius: 12, width: 50, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  item: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  extra: { fontFamily: font.regular, fontSize: 15, color: colors.soft },
  due: { fontFamily: font.regular, fontSize: 13, color: colors.redDark },
  meta: { fontFamily: font.regular, fontSize: 13, color: colors.soft },
  tip: { fontFamily: font.regular, fontSize: 14, color: colors.soft },
});
