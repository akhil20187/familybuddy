// The groceries on the kids' iPad (design: F-KidGroceries): what's on the list, and a box to add
// something that ran out. Grown-ups tick things off when they buy them.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type ListItem } from "@/lib/api";
import { colors, font } from "@/lib/theme";
import { ErrorText } from "@/lib/ui";

export default function KidGroceries() {
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState("");

  const load = useCallback(async () => {
    try {
      const list = await api.list("groceries");
      setItems(list.items.filter((i) => !i.done && !i.archived));
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function add() {
    const what = text.trim();
    if (!what || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.addToList("groceries", what);
      setText("");
      setAdded(what);
      load();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const sections = [...new Set((items ?? []).map((i) => i.section || "Other"))];

  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>Groceries</Text>
      <Text style={s.meta}>Something ran out? Add it here and the grown-ups will see it.</Text>
      <View style={s.addRow}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="What ran out? e.g. cornflakes"
          placeholderTextColor={colors.faint}
          style={s.input}
          onSubmitEditing={add}
          returnKeyType="done"
          aria-label="What ran out"
        />
        <Pressable accessibilityRole="button" onPress={add} style={[s.addButton, !text.trim() && { opacity: 0.4 }]}>
          <Text style={s.addText}>Add</Text>
        </Pressable>
      </View>
      {added ? <Text style={s.done}>✓ Added {added} to Groceries.</Text> : null}
      <ErrorText>{error}</ErrorText>
      {sections.map((sec) => (
        <View key={sec} style={{ gap: 2 }}>
          <Text style={s.section}>{sec}</Text>
          {(items ?? []).filter((i) => (i.section || "Other") === sec).map((i) => (
            <View key={i.name} style={s.row}>
              <Text style={s.item}>{i.name}</Text>
              {i.by ? <Text style={s.by}>{i.by}</Text> : null}
            </View>
          ))}
        </View>
      ))}
      {items && !items.length ? <Text style={s.meta}>The list is empty right now.</Text> : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 28, paddingTop: 32, gap: 16, maxWidth: 760 },
  title: { fontFamily: font.display, fontSize: 44, lineHeight: 48, letterSpacing: -1.2, color: colors.ink },
  meta: { fontFamily: font.regular, fontSize: 16, color: colors.meta },
  addRow: { flexDirection: "row", gap: 10 },
  input: { flex: 1, fontFamily: font.regular, fontSize: 17, color: colors.ink, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14 },
  addButton: { backgroundColor: colors.ink, borderRadius: 14, paddingHorizontal: 22, justifyContent: "center" },
  addText: { fontFamily: font.bold, fontSize: 17, color: colors.paper },
  done: { fontFamily: font.semibold, fontSize: 15, color: "#1E6B3C", backgroundColor: "#E3F1E8", borderRadius: 10, padding: 12, overflow: "hidden" },
  section: { fontFamily: font.semibold, fontSize: 14, color: colors.soft, paddingTop: 8 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  item: { flex: 1, fontFamily: font.regular, fontSize: 18, color: colors.ink },
  by: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
});
