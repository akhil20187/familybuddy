// One list (Groceries, Repairs, ...). Design: F-Groceries.
// - Groceries are grouped into shop sections.
// - Ticking moves an item down to "Bought" (or "Done"), crossed out; tap again to undo.
// - Bought items can be archived; the whole list can be cleared or archived. Nothing is lost:
//   tidied items go to the list's history, where a tap adds them again.
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type ListItem, type ListSharing } from "@/lib/api";
import { ListSharingBox } from "@/lib/ListSharing";
import { BackLink } from "@/lib/BackLink";
import { pretty } from "@/lib/pretty";
import { justSwiped, SwipeRow } from "@/lib/SwipeRow";
import { useSession } from "@/lib/session";
import { colors, font, personColour } from "@/lib/theme";
import { Button, ErrorText, Page, SectionHeading, styles } from "@/lib/ui";

const SECTION_ORDER = [
  "Fruit and veg", "Dairy and eggs", "Staples", "Breakfast and bakery",
  "Snacks and drinks", "Meat and fish", "Household", "Personal care", "Other",
];

/** What a ticked item is called on this list. */
function doneWord(list: string) {
  if (list === "groceries" || list.includes("shopping")) return "Bought";
  if (list.includes("repair")) return "Fixed";
  if (list.includes("bill")) return "Paid";
  return "Done";
}

/** "Milk, 2 litres" (the amount sits inline, as in the design). */
function label(item: ListItem) {
  const extras = Object.entries(item.fields ?? {}).map(([k, v]) => (k === "quantity" ? v : `${k} ${v}`));
  return [pretty(item.name), ...extras].join(", ");
}

/** "4:10pm" today, "yesterday", or "Mon 17 Nov". */
function when(iso: string | undefined | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (days === 0) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }).toLowerCase().replace(" ", "");
  if (days === 1) return "yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

export default function OneList() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { me } = useSession();
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [archived, setArchived] = useState(false);
  const [sharing, setSharing] = useState<ListSharing | null>(null);
  // What people see the list called (a private list is kept under a longer name), and a rename in progress.
  const [listLabel, setListLabel] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameError, setRenameError] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [showDone, setShowDone] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  // The item being edited, and what its box says now.
  const [editing, setEditing] = useState<{ item: string; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, all] = await Promise.all([api.list(name), api.lists()]);
      setItems(list.items);
      setListLabel(list.label ?? list.name);
      setSharing({ shared: list.shared ?? "family", people: list.people ?? [], owner: list.owner ?? null, canChange: Boolean(list.canChange) });
      setArchived(all.find((l) => l.name === name)?.archived ?? false);
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [name]);

  useEffect(() => {
    load();
  }, [load]);

  /** Run one change, then reload the list. */
  async function act(key: string, change: () => Promise<unknown>) {
    setBusy(key);
    setError("");
    try {
      await change();
      await load();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** The list is kept under a new name now (renamed, made private, or shared): open it there. */
  const moveTo = (key: string) => router.replace({ pathname: "/lists/[name]", params: { name: key } });

  async function rename() {
    const to = (renaming ?? "").trim();
    if (!to) return setRenameError("Type the new name.");
    if (to.toLowerCase() === listLabel) return setRenaming(null);
    setBusy("rename");
    setRenameError("");
    try {
      const answer = await api.renameList(name, to);
      setRenaming(null);
      moveTo(answer.list);
    } catch (problem) {
      setRenameError((problem as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const add = (text = draft.trim()) => {
    if (!text || busy) return;
    act("add", async () => {
      await api.addToList(name, text);
      setDraft("");
    });
  };

  const word = doneWord(listLabel || (name ?? ""));
  const open = (items ?? []).filter((i) => !i.done && !i.archived);
  const done = (items ?? []).filter((i) => i.done && !i.archived);
  const history = (items ?? []).filter((i) => i.archived);
  const grouped = name === "groceries";
  const sections = grouped
    ? SECTION_ORDER.map((sec) => ({ sec, rows: open.filter((i) => (i.section ?? "Other") === sec) })).filter((g) => g.rows.length)
    : [{ sec: "", rows: open }];

  const who = (by: string | null | undefined) => (by && me && by === me.name ? "You" : by);

  function startEdit(item: ListItem) {
    if (justSwiped()) return; // the end of a swipe, not a tap
    setError("");
    setEditing({ item: item.name, text: label(item) });
  }

  function saveEdit() {
    if (!editing) return;
    const { item, text } = editing;
    const before = items?.find((i) => i.name === item);
    setEditing(null);
    if (!text.trim() || (before && text.trim() === label(before))) return; // nothing changed
    act(item, () => api.editItem(name, item, text.trim()));
  }

  // Called as a plain function (not <Row/>), so the edit box keeps focus while typing.
  function renderRow(item: ListItem) {
    const ticked = Boolean(item.done);
    const isEditing = editing?.item === item.name;
    return (
      <View style={[styles.row, { paddingVertical: 8 }]}>
        <Pressable
          accessibilityRole="checkbox"
          aria-checked={ticked}
          aria-label={ticked ? `Put ${item.name} back on the list` : `Tick off ${item.name}`}
          onPress={() => act(item.name, () => (ticked ? api.untick(name, item.name) : api.tickOff(name, item.name)))}
          style={[s.tick, ticked && s.tickOn]}
          hitSlop={12}
        >
          {ticked ? <Ionicons name="checkmark" size={14} color={colors.paper} /> : null}
        </Pressable>
        {isEditing ? (
          <View style={{ flex: 1 }}>
            <TextInput
              value={editing.text}
              onChangeText={(text) => setEditing({ item: item.name, text })}
              onSubmitEditing={saveEdit}
              onBlur={saveEdit}
              onKeyPress={(e: any) => {
                if (e.nativeEvent.key === "Escape") setEditing(null);
              }}
              autoFocus
              selectTextOnFocus
              returnKeyType="done"
              aria-label={`Edit ${item.name}`}
              style={s.editInput}
            />
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            aria-label={`Edit ${item.name}`}
            onPress={() => (ticked ? null : startEdit(item))}
            style={{ flex: 1, gap: 2 }}
          >
            <Text style={[styles.rowText, ticked && s.crossed]}>{label(item)}</Text>
            {item.due && !ticked ? <Text style={s.due}>Due {item.due}</Text> : null}
          </Pressable>
        )}
        {isEditing ? (
          <Pressable
            accessibilityRole="button"
            aria-label={`Delete ${item.name}`}
            // onPressIn runs before the box loses focus, so Delete wins over saving.
            onPressIn={() => {
              setEditing(null);
              act(item.name, () => api.deleteItem(name, item.name));
            }}
            hitSlop={8}
          >
            <Text style={s.delete}>Delete</Text>
          </Pressable>
        ) : ticked ? (
          <Text style={s.meta}>{[who(item.done?.by), when(item.done?.at)].filter(Boolean).join(" · ")}</Text>
        ) : item.by ? (
          <Text style={[s.by, { color: who(item.by) === "You" ? colors.meta : personColour(item.by) }]}>{who(item.by)}</Text>
        ) : null}
      </View>
    );
  }

  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }} keyboardShouldPersistTaps="handled">
        <View style={s.topRow}>
          <BackLink label="Lists" fallback="/lists" />
          {archived ? <Text style={s.shared}>Archived</Text> : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
          <Text style={styles.title}>{pretty(listLabel || (name ?? ""))}</Text>
          {items ? <Text style={s.count}>{open.length}</Text> : null}
          {sharing?.canChange && renaming === null ? (
            <Pressable accessibilityRole="button" aria-label="Rename this list" onPress={() => { setRenameError(""); setRenaming(listLabel); }} style={{ marginLeft: "auto" }}>
              <Text style={s.link}>Rename</Text>
            </Pressable>
          ) : null}
        </View>
        {renaming !== null ? (
          <View style={s.confirm}>
            <TextInput
              value={renaming}
              onChangeText={setRenaming}
              autoFocus
              style={s.editInput}
              aria-label="New name for this list"
              onSubmitEditing={() => rename()}
              returnKeyType="done"
            />
            <ErrorText>{renameError}</ErrorText>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}><Button title="Save name" onPress={() => rename()} busy={busy === "rename"} /></View>
              <View style={{ flex: 1 }}><Button title="Cancel" kind="outline" onPress={() => setRenaming(null)} /></View>
            </View>
          </View>
        ) : null}

        {sharing && me ? <ListSharingBox name={name} info={sharing} meId={me.id} onChanged={(movedTo) => (movedTo ? moveTo(movedTo) : load())} /> : null}

        <View style={s.addBox}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Add an item…"
            placeholderTextColor={colors.faint}
            style={s.addInput}
            aria-label={`Add to ${listLabel || name}`}
            onSubmitEditing={() => add()}
            returnKeyType="done"
          />
          <Pressable accessibilityRole="button" aria-label="Add" onPress={() => add()} style={[s.addButton, !draft.trim() && { opacity: 0.5 }]}>
            {busy === "add" ? <ActivityIndicator color={colors.soft} /> : <Ionicons name="add" size={22} color={colors.ink} />}
          </Pressable>
        </View>
        <ErrorText>{error}</ErrorText>

        {items === null && !error ? <ActivityIndicator color={colors.red} /> : null}
        {items && open.length === 0 ? (
          <Text style={styles.body}>
            {done.length ? `Everything's ${word.toLowerCase()}. ` : "Nothing on this list. "}Add something above, or ask Buddy.
          </Text>
        ) : null}

        {sections.map(({ sec, rows }) =>
          rows.length ? (
            <View key={sec || "items"}>
              {sec ? <SectionHeading>{sec}</SectionHeading> : null}
              {rows.map((item) => (
                <SwipeRow
                  key={item.name}
                  disabled={editing?.item === item.name}
                  onDelete={() => act(item.name, () => api.deleteItem(name, item.name))}
                  onComplete={() => act(item.name, () => api.tickOff(name, item.name))}
                  completeLabel={word}
                >
                  {renderRow(item)}
                </SwipeRow>
              ))}
            </View>
          ) : null,
        )}

        {done.length > 0 && (
          <View>
            <Pressable accessibilityRole="button" aria-expanded={showDone} onPress={() => setShowDone(!showDone)} style={s.fold}>
              <Text style={s.foldText}>{word} · {done.length} {showDone ? "⌄" : "›"}</Text>
            </Pressable>
            {showDone ? (
              <>
                {done.map((item) => (
                  <SwipeRow
                    key={item.name}
                    onDelete={() => act(item.name, () => api.deleteItem(name, item.name))}
                    onComplete={() => act(item.name, () => api.untick(name, item.name))}
                    completeLabel="Put back"
                  >
                    {renderRow(item)}
                  </SwipeRow>
                ))}
                <Pressable accessibilityRole="button" onPress={() => act("archive-bought", () => api.archiveBought(name))} style={{ paddingTop: 10 }}>
                  <Text style={s.link}>{busy === "archive-bought" ? "Archiving…" : `Archive ${word.toLowerCase()} items`}</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        )}

        {history.length > 0 && (
          <View>
            <Pressable accessibilityRole="button" aria-expanded={showHistory} onPress={() => setShowHistory(!showHistory)} style={s.fold}>
              <Text style={s.foldText}>History · {history.length} {showHistory ? "⌄" : "›"}</Text>
            </Pressable>
            {showHistory ? (
              <>
                <Text style={s.tip}>Tap something to add it again.</Text>
                {history.slice(-40).reverse().map((item) => (
                  <Pressable key={item.name} accessibilityRole="button" aria-label={`Add ${item.name} again`} onPress={() => add(item.name)} style={[styles.row, { paddingVertical: 8 }]}>
                    <Ionicons name="add-circle-outline" size={20} color={colors.faint} />
                    <Text style={[styles.rowText, { flex: 1, color: colors.meta }]}>{label(item)}</Text>
                    <Text style={s.meta}>{when(item.archived)}</Text>
                  </Pressable>
                ))}
              </>
            ) : null}
          </View>
        )}

        {items && items.length > 0 ? (
          <View style={{ gap: 10, paddingTop: 12 }}>
            {confirmClear ? (
              <View style={s.confirm}>
                <Text style={styles.rowText}>Clear everything on {pretty(listLabel || (name ?? ""))}? It all goes to History, so nothing is lost.</Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Button title="Yes, clear it" busy={busy === "clear"} onPress={() => act("clear", async () => { await api.clearList(name); setConfirmClear(false); })} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button title="Cancel" kind="outline" onPress={() => setConfirmClear(false)} />
                  </View>
                </View>
              </View>
            ) : (
              <Button title="Clear list and start fresh" kind="outline" onPress={() => setConfirmClear(true)} />
            )}
            <Button
              title={archived ? "Bring this list back" : "Archive this list"}
              kind="outline"
              busy={busy === "archive"}
              onPress={() =>
                act("archive", async () => {
                  await api.archiveList(name, !archived);
                  if (!archived) router.replace("/lists");
                })
              }
            />
          </View>
        ) : null}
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
  crossed: { color: colors.meta, textDecorationLine: "line-through" },
  due: { fontFamily: font.regular, fontSize: 13, color: colors.redText },
  by: { fontFamily: font.semibold, fontSize: 12 },
  meta: { fontFamily: font.regular, fontSize: 12, color: colors.meta },
  fold: { paddingVertical: 8 },
  foldText: { fontFamily: font.semibold, fontSize: 14, color: colors.soft },
  link: { fontFamily: font.semibold, fontSize: 15, color: colors.redText },
  tip: { fontFamily: font.regular, fontSize: 14, color: colors.meta, paddingBottom: 4 },
  editInput: {
    fontFamily: font.regular, fontSize: 16, color: colors.ink, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.red, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6,
  },
  delete: { fontFamily: font.semibold, fontSize: 14, color: colors.redText },
  confirm: { gap: 12, padding: 14, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 12 },
});
