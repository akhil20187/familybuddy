// The family's files from chats: ones Buddy sent and ones people uploaded.
// Grown-ups see everyone's and can delete any (with a confirm step); a kid sees only their own.
import Ionicons from "@expo/vector-icons/Ionicons";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { api, fileUrl, type FamilyFile } from "@/lib/api";
import { sizeLabel } from "@/lib/FileCard";
import { colors, font } from "@/lib/theme";
import { Button, ErrorText, styles } from "@/lib/ui";

const open = (url: string) => {
  if (Platform.OS === "web") window.open(url, "_blank", "noopener");
  else Linking.openURL(url);
};

function iconFor(mime: string): keyof typeof Ionicons.glyphMap {
  if (mime.startsWith("image/")) return "image-outline";
  if (mime.startsWith("video/")) return "film-outline";
  if (mime === "application/pdf") return "document-text-outline";
  if (/spreadsheet|excel|csv/.test(mime)) return "grid-outline";
  if (/presentation|powerpoint/.test(mime)) return "easel-outline";
  return "document-outline";
}

const when = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export function FilesList({ canDelete }: { canDelete: boolean }) {
  const [files, setFiles] = useState<FamilyFile[] | null>(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setFiles(await api.files());
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function remove(id: number) {
    setBusy(true);
    try {
      await api.removeFile(id);
      setConfirming(null);
      await load();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <ErrorText>{error}</ErrorText>
      {files && !files.length ? <Text style={styles.body}>No files yet. Files Buddy sends, and files you add in a chat, show up here.</Text> : null}
      {files?.map((f) => (
        <View key={f.id} style={s.row}>
          <Pressable accessibilityRole="link" aria-label={`Open ${f.name}`} onPress={() => open(fileUrl(f.url))} style={s.main}>
            <View style={s.icon}><Ionicons name={iconFor(f.mime)} size={20} color={colors.ink} /></View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={s.name} numberOfLines={2}>{f.name}</Text>
              <Text style={styles.rowMeta}>
                {canDelete ? `${f.owner}'s chat · ` : ""}{f.from === "buddy" ? "From Buddy" : "Added"} · {when(f.createdAt)} · {sizeLabel(f.size)}
              </Text>
            </View>
          </Pressable>
          {canDelete ? (
            confirming === f.id ? (
              <View style={s.confirm}>
                <Text style={styles.rowText}>Delete {f.name}? It goes from the chat too, and can't be brought back.</Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button title="Yes, delete" kind="outline" onPress={() => remove(f.id)} busy={busy} />
                  <Button title="Keep it" kind="quiet" onPress={() => setConfirming(null)} />
                </View>
              </View>
            ) : (
              <Pressable accessibilityRole="button" aria-label={`Delete ${f.name}`} onPress={() => setConfirming(f.id)} hitSlop={8}>
                <Text style={styles.link}>Delete</Text>
              </Pressable>
            )
          ) : null}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  main: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 220 },
  icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  confirm: { width: "100%", gap: 8, paddingTop: 4 },
});
