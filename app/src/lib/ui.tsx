// Small shared pieces: the wordmark, form fields, buttons and the page frame.
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, font } from "./theme";

export function Wordmark({ size = 28 }: { size?: number }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: size * 0.3 }}>
      <View style={[styles.icon, { width: size * 1.25, height: size * 1.25, borderRadius: size * 0.3 }]}>
        <View style={[styles.door, { width: size * 0.5, height: size * 0.68, borderTopLeftRadius: size * 0.25, borderTopRightRadius: size * 0.25 }]} />
      </View>
      <Text style={[styles.word, { fontSize: size }]}>buddy</Text>
    </View>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.column}>{children}</View>
    </SafeAreaView>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor="#9C978D"
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
        aria-label={label}
        {...props}
      />
    </View>
  );
}

export function Button({ title, onPress, busy, kind = "main" }: { title: string; onPress: () => void; busy?: boolean; kind?: "main" | "quiet" }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={busy ? undefined : onPress}
      style={({ pressed }) => [kind === "main" ? styles.main : styles.quiet, pressed && { opacity: 0.85 }]}
    >
      {busy ? (
        <ActivityIndicator color={kind === "main" ? colors.cream : colors.red} />
      ) : (
        <Text style={kind === "main" ? styles.mainText : styles.quietText}>{title}</Text>
      )}
    </Pressable>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text role="alert" style={styles.error}>{children}</Text> : null;
}

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.cream },
  column: { flex: 1, width: "100%", maxWidth: 560, alignSelf: "center", paddingHorizontal: 20 },
  icon: { backgroundColor: colors.red, alignItems: "center", justifyContent: "flex-end", paddingBottom: "10%" },
  door: { backgroundColor: colors.cream },
  word: { fontFamily: font.bold, color: colors.ink, letterSpacing: -0.8 },
  title: { fontFamily: font.bold, fontSize: 28, color: colors.ink, letterSpacing: -0.6 },
  body: { fontFamily: font.regular, fontSize: 17, color: colors.soft, lineHeight: 24 },
  label: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  input: {
    fontFamily: font.regular, fontSize: 17, color: colors.ink, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
  },
  main: { backgroundColor: colors.red, borderRadius: 12, paddingVertical: 14, alignItems: "center", minHeight: 50, justifyContent: "center" },
  mainText: { fontFamily: font.semibold, fontSize: 17, color: colors.cream },
  quiet: { paddingVertical: 12, alignItems: "center" },
  quietText: { fontFamily: font.semibold, fontSize: 16, color: colors.red },
  error: { fontFamily: font.semibold, fontSize: 15, color: colors.redDark },
});
