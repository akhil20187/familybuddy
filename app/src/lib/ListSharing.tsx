// "Who can see this" on a list: the whole family, just me, or me and people I pick.
// Only whoever made the list can change it (or anyone, for an old list nobody owns yet).
// The groceries always stay with the whole family.
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api, type ListSharing, type Person } from "./api";
import { Avatar } from "./Avatar";
import { colors, font, personColour } from "./theme";
import { ErrorText, styles } from "./ui";

/** "Whole family", "Just you", "You and Priya". */
export function sharingLabel(info: Pick<ListSharing, "shared" | "people">, meId: string | undefined, family: Person[]) {
  if (info.shared === "family") return "Whole family";
  const others = info.people.filter((p) => p !== meId).map((p) => family.find((f) => f.id === p)?.name.split(" ")[0] ?? "someone");
  if (!others.length) return "Just you";
  return (info.people.includes(meId ?? "") ? "You and " : "") + others.join(", ");
}

export function ListSharingBox({ name, info, meId, onChanged }: {
  name: string;
  info: ListSharing;
  meId: string;
  /** Called after a change, with the list's new kept name if it moved (made private, or shared). */
  onChanged: (movedTo?: string) => void;
}) {
  const [family, setFamily] = useState<Person[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api.family().then(setFamily).catch(() => {});
  }, []);

  async function choose(people: string[] | null) {
    setBusy(true);
    setError("");
    try {
      const answer = await api.shareList(name, people);
      onChanged(answer?.list && answer.list !== name ? answer.list : undefined);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const label = sharingLabel(info, meId, family);
  const others = family.filter((p) => p.id !== meId);
  const picked = new Set(info.shared === "family" ? [] : info.people);

  return (
    <View style={{ gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        aria-label={`Who can see this: ${label}`}
        aria-expanded={open}
        disabled={!info.canChange}
        onPress={() => setOpen(!open)}
        style={s.row}
      >
        <Text style={s.lead}>Who can see this</Text>
        <Text style={s.value}>{label}</Text>
        {info.canChange ? <Text style={styles.chevron}>{open ? "⌄" : "›"}</Text> : null}
      </Pressable>
      {open && info.canChange ? (
        <View style={s.box}>
          <View style={s.chips}>
            {[
              { key: "family", title: "Whole family", on: info.shared === "family", go: () => choose(null) },
              { key: "me", title: "Just me", on: info.shared === "me", go: () => choose([meId]) },
            ].map((o) => (
              <Pressable key={o.key} accessibilityRole="button" aria-pressed={o.on} disabled={busy} onPress={o.go} style={[s.chip, o.on && s.chipOn]}>
                <Text style={[s.chipText, o.on && { color: colors.paper }]}>{o.title}</Text>
              </Pressable>
            ))}
          </View>
          {others.length ? (
            <>
              <Text style={styles.rowMeta}>Or share with:</Text>
              <View style={s.chips}>
                {others.map((p) => {
                  const on = picked.has(p.id);
                  const next = on ? [...picked].filter((id) => id !== p.id) : [...picked, p.id];
                  return (
                    <Pressable
                      key={p.id}
                      accessibilityRole="button"
                      aria-pressed={on}
                      disabled={busy}
                      onPress={() => choose([meId, ...next.filter((id) => id !== meId)])}
                      style={[s.chip, on && s.chipOn]}
                    >
                      <Avatar name={p.name} size={20} colour={personColour(p.name)} photoKey={`user:${p.id}`} />
                      <Text style={[s.chipText, on && { color: colors.paper }]}>{p.name.split(" ")[0]}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}
          <Text style={styles.rowMeta}>Nobody else sees it, Buddy included, unless you share it.</Text>
          <ErrorText>{error}</ErrorText>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  lead: { fontFamily: font.regular, fontSize: 14, color: colors.meta },
  value: { fontFamily: font.semibold, fontSize: 14, color: colors.ink, marginLeft: "auto" },
  box: { gap: 10, padding: 14, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 36,
    borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: colors.ink },
});
