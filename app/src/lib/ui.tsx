// Small shared pieces: the logo, form fields, buttons and the page frame.
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { colors, font } from "./theme";

/** The Doorway icon from Logo-Final. The eyes are dropped when it is small, so the door stays crisp. */
export function DoorwayIcon({ size = 38 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityElementsHidden importantForAccessibility="no">
      <Rect width={100} height={100} rx={24} fill={colors.red} />
      <Path d="M30 80 V48 a20 20 0 0 1 40 0 V80 Z" fill={colors.cream} />
      {size >= 32 ? (
        <>
          <Circle cx={43} cy={56} r={3.6} fill={colors.ink} />
          <Circle cx={57} cy={56} r={3.6} fill={colors.ink} />
        </>
      ) : null}
    </Svg>
  );
}

/** Logo-Final lettering: [family name, heavy] • buddy (lighter, grey). No family name is set yet. */
export function Wordmark({ size = 28, family }: { size?: number; family?: string }) {
  const dot = Math.max(5, Math.round(size * 0.27));
  return (
    <View accessibilityRole="header" aria-label={family ? `${family} buddy` : "buddy"} style={{ flexDirection: "row", alignItems: "center", gap: size * 0.32 }}>
      <DoorwayIcon size={Math.round(size * 1.3)} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: size * 0.23 }}>
        {family ? <Text style={[s.family, { fontSize: size }]}>{family.toLowerCase()}</Text> : null}
        <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: colors.red }} />
        <Text style={[s.buddy, { fontSize: size }]}>buddy</Text>
      </View>
    </View>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.page} edges={["top", "left", "right"]}>
      <View style={styles.column}>{children}</View>
    </SafeAreaView>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.faint}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
        aria-label={label}
        {...props}
      />
    </View>
  );
}

export function Button({ title, onPress, busy, kind = "main" }: { title: string; onPress: () => void; busy?: boolean; kind?: "main" | "quiet" | "outline" }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={busy ? undefined : onPress}
      style={({ pressed }) => [styles[kind], pressed && { opacity: 0.85 }]}
    >
      {busy ? (
        <ActivityIndicator color={kind === "main" ? colors.paper : colors.red} />
      ) : (
        <Text style={kind === "main" ? styles.mainText : styles.quietText}>{title}</Text>
      )}
    </Pressable>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text role="alert" style={styles.error}>{children}</Text> : null;
}

/** Small grey heading above a group of rows: "Family · 6 people". */
export function SectionHeading({ children }: { children: ReactNode }) {
  return <Text style={styles.section}>{children}</Text>;
}

const s = StyleSheet.create({
  family: { fontFamily: font.heavy, color: colors.ink, letterSpacing: -0.8 },
  buddy: { fontFamily: font.semibold, color: colors.soft, letterSpacing: -0.4 },
});

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.cream },
  column: { flex: 1, width: "100%", maxWidth: 560, alignSelf: "center", paddingHorizontal: 20 },
  title: { fontFamily: font.heavy, fontSize: 34, lineHeight: 38, color: colors.ink, letterSpacing: -1 },
  body: { fontFamily: font.regular, fontSize: 16, color: colors.meta, lineHeight: 23 },
  label: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  section: { fontFamily: font.semibold, fontSize: 13, color: colors.soft },
  input: {
    fontFamily: font.regular, fontSize: 16, color: colors.ink, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
  },
  main: { backgroundColor: colors.red, borderRadius: 12, paddingVertical: 14, alignItems: "center", minHeight: 50, justifyContent: "center" },
  mainText: { fontFamily: font.bold, fontSize: 16, color: colors.paper },
  quiet: { paddingVertical: 12, alignItems: "center" },
  outline: {
    backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: 12,
    paddingVertical: 14, alignItems: "center", minHeight: 50, justifyContent: "center",
  },
  quietText: { fontFamily: font.semibold, fontSize: 16, color: colors.redText },
  link: { fontFamily: font.medium, fontSize: 16, color: colors.redText },
  error: { fontFamily: font.semibold, fontSize: 15, color: colors.redDark },
  /** A flat row on the cream page with a line under it (Look F has no cards around rows). */
  row: {
    flexDirection: "row", alignItems: "center", minHeight: 50, paddingVertical: 11,
    borderBottomWidth: 1, borderBottomColor: colors.line, gap: 12,
  },
  rowText: { fontFamily: font.regular, fontSize: 16, color: colors.ink },
  rowMeta: { fontFamily: font.regular, fontSize: 14, color: colors.meta },
  chevron: { fontFamily: font.regular, fontSize: 20, color: colors.faint },
});
