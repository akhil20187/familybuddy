// Small shared pieces: the logo, form fields, buttons and the page frame.
import { useId, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Stop } from "react-native-svg";
import { colors, font } from "./theme";

/**
 * Buddy, the little coral friend from the Family Buddy website. When it is small the shine and
 * the pink cheeks are dropped, so the face stays clear.
 */
export function BuddyIcon({ size = 38 }: { size?: number }) {
  const id = `buddy${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const detail = size >= 28;
  return (
    <Svg width={size} height={size} viewBox="-6 -2 112 104" accessibilityElementsHidden importantForAccessibility="no">
      <Defs>
        <RadialGradient id={id} cx="34%" cy="28%" r="85%">
          <Stop offset="0" stopColor="#FF8A6B" />
          <Stop offset="0.55" stopColor="#E5402C" />
          <Stop offset="1" stopColor="#BF2C1A" />
        </RadialGradient>
      </Defs>
      <Path d="M51 16C49 9 53 4 60 4.5C56 7 55 11 56.5 16.5" fill="#BF2C1A" />
      <Path d="M50 15C73 15 88 31 88 55C88 77 72 91 50 91C28 91 12 77 12 55C12 31 27 15 50 15Z" fill={`url(#${id})`} />
      {detail ? <Ellipse cx={36} cy={29} rx={11} ry={5.5} transform="rotate(-24 36 29)" fill="#FFFFFF" opacity={0.35} /> : null}
      <Ellipse cx={38} cy={53} rx={5.2} ry={7} fill="#1A1720" />
      <Circle cx={39.8} cy={50.4} r={2} fill="#FFFFFF" />
      <Ellipse cx={62} cy={53} rx={5.2} ry={7} fill="#1A1720" />
      <Circle cx={63.8} cy={50.4} r={2} fill="#FFFFFF" />
      {detail ? (
        <>
          <Ellipse cx={28} cy={64} rx={6} ry={3.4} fill="#FFB3C1" opacity={0.85} />
          <Ellipse cx={72} cy={64} rx={6} ry={3.4} fill="#FFB3C1" opacity={0.85} />
        </>
      ) : null}
      <Path d="M44.5 63.5Q50 70.5 55.5 63.5Q50 66 44.5 63.5Z" fill="#1A1720" stroke="#1A1720" strokeWidth={2.4} strokeLinejoin="round" />
    </Svg>
  );
}

/** The website lettering: Buddy, then [family name, heavy] buddy (lighter, grey). */
export function Wordmark({ size = 28, family }: { size?: number; family?: string }) {
  return (
    <View accessibilityRole="header" aria-label={family ? `${family} buddy` : "buddy"} style={{ flexDirection: "row", alignItems: "center", gap: size * 0.32 }}>
      <BuddyIcon size={Math.round(size * 1.3)} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: size * 0.23 }}>
        {family ? <Text style={[s.family, { fontSize: size }]}>{family.toLowerCase()}</Text> : null}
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
  family: { fontFamily: font.logo, color: colors.ink, letterSpacing: -1 },
  buddy: { fontFamily: font.logo, color: colors.ink, letterSpacing: -1 },
});

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.cream },
  column: { flex: 1, width: "100%", maxWidth: 560, alignSelf: "center", paddingHorizontal: 20 },
  title: { fontFamily: font.display, fontSize: 34, lineHeight: 38, color: colors.ink, letterSpacing: -1 },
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

/** A box for when something went wrong: what happened, and what to do about it. */
export function Problem({ title, children, action }: { title: string; children: ReactNode; action?: { title: string; onPress: () => void } }) {
  return (
    <View role="alert" style={p.box}>
      <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
        <View style={p.mark}><Text style={p.markText}>!</Text></View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={p.title}>{title}</Text>
          <Text style={p.body}>{children}</Text>
        </View>
      </View>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} style={p.action}>
          <Text style={p.actionText}>{action.title}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const p = StyleSheet.create({
  box: { backgroundColor: "#FDECE8", borderWidth: 1, borderColor: "#F4C9BF", borderRadius: 14, padding: 14, gap: 12 },
  mark: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.redDark, alignItems: "center", justifyContent: "center", marginTop: 1 },
  markText: { fontFamily: font.bold, fontSize: 14, color: colors.paper },
  title: { fontFamily: font.bold, fontSize: 16, color: colors.redDark },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: colors.ink },
  action: { alignSelf: "flex-start", backgroundColor: colors.paper, borderWidth: 1, borderColor: "#F4C9BF", borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  actionText: { fontFamily: font.semibold, fontSize: 15, color: colors.redText },
});
