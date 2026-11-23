// A file in a chat message: a picture shows as a picture, a video plays, anything else is a
// card (icon, name, size) that opens or downloads it. A removed Family paper says so.
import Ionicons from "@expo/vector-icons/Ionicons";
import { createElement, useState } from "react";
import { Image, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { fileUrl, type ChatFile } from "@/lib/api";
import { colors, font } from "@/lib/theme";

export function sizeLabel(bytes: number) {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

function iconFor(mime: string): keyof typeof Ionicons.glyphMap {
  if (mime === "application/pdf") return "document-text-outline";
  if (/spreadsheet|excel|csv/.test(mime)) return "grid-outline";
  if (/presentation|powerpoint/.test(mime)) return "easel-outline";
  if (/word/.test(mime)) return "document-outline";
  if (mime.startsWith("video/")) return "film-outline";
  if (mime.startsWith("image/")) return "image-outline";
  return "attach-outline";
}

const open = (url: string) => {
  if (Platform.OS === "web") window.open(url, "_blank", "noopener");
  else Linking.openURL(url);
};

export function FileCard({ file, onDark }: { file: ChatFile; onDark?: boolean }) {
  const [broken, setBroken] = useState(false);
  const url = fileUrl(file.url);
  if (file.removed) {
    return (
      <View style={[s.card, onDark && s.cardOnDark]}>
        <Ionicons name="trash-outline" size={20} color={colors.meta} />
        <Text style={[s.meta, { flex: 1 }]}>{file.name === "Family paper" ? "This paper was removed." : "This file was deleted."}</Text>
      </View>
    );
  }
  if (!file.url) {
    // Still on its way to the server.
    return (
      <View style={[s.card, onDark && s.cardOnDark]}>
        <Ionicons name={iconFor(file.mime)} size={24} color={onDark ? colors.paper : colors.ink} />
        <Text style={[s.name, { flex: 1 }, onDark && { color: colors.paper }]} numberOfLines={2}>{file.name} · Sending…</Text>
      </View>
    );
  }
  if (file.mime.startsWith("image/") && !broken) {
    return (
      <Pressable accessibilityRole="imagebutton" aria-label={`Open ${file.name}`} onPress={() => open(url)}>
        <Image source={{ uri: url }} style={s.picture} resizeMode="contain" onError={() => setBroken(true)} accessibilityLabel={file.name} />
      </Pressable>
    );
  }
  if (file.mime.startsWith("video/") && Platform.OS === "web") {
    return createElement("video", { src: url, controls: true, preload: "metadata", style: { width: "100%", maxWidth: 320, borderRadius: 12 } });
  }
  return (
    <Pressable accessibilityRole="button" aria-label={`Open ${file.name}`} onPress={() => open(url)} style={[s.card, onDark && s.cardOnDark]}>
      <Ionicons name={iconFor(file.mime)} size={24} color={onDark ? colors.paper : colors.ink} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.name, onDark && { color: colors.paper }]} numberOfLines={2}>{file.name}</Text>
        <Text style={[s.meta, onDark && { color: colors.paper, opacity: 0.8 }]}>{sizeLabel(file.size)} · Tap to open</Text>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  picture: { width: 260, height: 200, maxWidth: "100%", borderRadius: 12, backgroundColor: "rgba(0,0,0,0.04)" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.05)",
    minWidth: 200,
    maxWidth: 300,
  },
  cardOnDark: { backgroundColor: "rgba(255,255,255,0.16)" },
  name: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  meta: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
});
