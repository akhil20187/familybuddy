// One list (Groceries, Repairs, ...): add things, see who added them, tick them off (design: F-Groceries).
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type ListItem } from "@/lib/api";
import { BackLink } from "@/lib/BackLink";
import { pretty } from "@/lib/pretty";
import { useSession } from "@/lib/session";
import { colors, font, personColour } from "@/lib/theme";
import { ErrorText, Page, styles } from "@/lib/ui";

/** "Milk, 2 litres" (the amount sits inline, as in the design). */
function label(item: ListItem) {
  const extras = Object.entries(item.fields ?? {}).map(([k, v]) => (k === "quantity" ? v : `${k} ${v}`));
  return [pretty(item.name), ...extras].join(", ");
}

export default function OneList() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { me } = useSession();
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ticked, setTicked] = useState<string | null>(null);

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
    setTicked(item);
    setError("");
    try {
      await api.tickOff(name, item);
      setItems((now) => now?.filter((i) => i.name !== item) ?? null);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setTicked(null);
    }
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }} keyboardShouldPersistTaps="handled">
        <View style={s.topRow}>
          <BackLink label="Lists" fallback="/lists" />
          <Text style={s.shared}>Shared with the whole family</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
          <Text style={styles.title}>{pretty(name ?? "")}</Text>
          {items ? <Text style={s.count}>{items.length}</Text> : null}
        </View>

        <View style={s.addBox}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Add an item…"
            placeholderTextColor={colors.faint}
            style={s.addInput}
            aria-label={`Add to ${name}`}
            onSubmitEditing={add}
            returnKeyType="done"
          />
          <Pressable accessibilityRole="button" aria-label="Add" onPress={add} style={[s.addButton, !draft.trim() && { opacity: 0.5 }]}>
            {busy ? <ActivityIndicator color={colors.soft} /> : <Ionicons name="add" size={22} color={colors.ink} />}
          </Pressable>
        </View>
        <ErrorText>{error}</ErrorText>

        {items === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {items && items.length === 0 ? <Text style={styles.body}>Nothing on this list. Add something above, or ask Buddy.</Text> : null}
        {items && items.length > 0 && (
          <View>
            {items.map((item) => {
              const mine = item.by && me && item.by === me.name;
              return (
                <View key={item.name} style={[styles.row, { paddingVertical: 8 }]}>
                  <Pressable
                    accessibilityRole="checkbox"
                    aria-checked={ticked === item.name}
                    aria-label={`Tick off ${item.name}`}
                    onPress={() => tick(item.name)}
                    style={[s.tick, ticked === item.name && s.tickOn]}
                    hitSlop={12}
                  >
                    {ticked === item.name ? <Ionicons name="checkmark" size={14} color={colors.paper} /> : null}
                  </Pressable>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.rowText}>{label(item)}</Text>
                    {item.due ? <Text style={s.due}>Due {item.due}</Text> : null}
                  </View>
                  {item.by ? (
                    <Text style={[s.by, { color: mine ? colors.meta : personColour(item.by) }]}>{mine ? "You" : item.by}</Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
        <Text style={s.tip}>Tick something to take it off the list.</Text>
      </ScrollView>
    </Page>
  );
}

const s = StyleSheet.create({
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  shared: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
  count: { fontFamily: font.medium, fontSize: 20, color: colors.soft },
  addBox: {
    flexDirection: "row", alignItems: "center", backgroundColor: colors.paper, borderWidth: 1,
    borderColor: colors.line, borderRadius: 12, paddingLeft: 14, paddingRight: 6, paddingVertical: 6,
  },
  addInput: { flex: 1, fontFamily: font.regular, fontSize: 16, color: colors.ink, paddingVertical: 6 },
  addButton: { width: 38, height: 38, borderRadius: 9, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  tick: { width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: colors.faint, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.red, borderColor: colors.red },
  due: { fontFamily: font.regular, fontSize: 13, color: colors.redText },
  by: { fontFamily: font.semibold, fontSize: 12 },
  tip: { fontFamily: font.regular, fontSize: 14, color: colors.meta },
});
