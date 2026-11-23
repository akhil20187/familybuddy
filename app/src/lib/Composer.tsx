// The "Add or ask…" bar from the designs (F-Parent, F-Chat): + to attach a photo or PDF,
// the text box, send, and a red Speak button (hold to talk; your words fill the box).
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, type Href } from "expo-router";
import { useRef, useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors, font } from "./theme";

/** The browser's own speech-to-text, where it has one (Chrome, Edge, Safari). */
function speechRecognition(): any {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  const w = window as any;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ATTACH: { title: string; about: string; icon: keyof typeof Ionicons.glyphMap; href: Href }[] = [
  { title: "School calendar", about: "Holidays, exams, events — Buddy adds them to the calendar", icon: "calendar-outline", href: { pathname: "/calendar/upload", params: { kind: "calendar" } } },
  { title: "Timetable", about: "A child's weekly periods", icon: "time-outline", href: { pathname: "/calendar/upload", params: { kind: "timetable" } } },
  { title: "Family paper", about: "Passport, insurance, car papers — kept safe for grown-ups", icon: "document-text-outline", href: "/lists/papers" },
];

export function Composer({ value, onChange, onSend, placeholder = "Add or ask…", busy, multiline, attach = true }: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  placeholder?: string;
  busy?: boolean;
  multiline?: boolean;
  /** The + button for uploads (grown-ups only). */
  attach?: boolean;
}) {
  const [attaching, setAttaching] = useState(false);
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState("");
  const recogniser = useRef<any>(null);
  const before = useRef("");
  const ready = Boolean(value.trim()) && !busy;

  function startSpeaking() {
    const Speech = speechRecognition();
    if (!Speech) {
      setNote("Speaking isn't available in this browser. Try Chrome or Safari, or type instead.");
      return;
    }
    setNote("");
    const r = new Speech();
    r.lang = navigator.language || "en-IN";
    r.interimResults = true;
    r.continuous = true;
    before.current = value ? value.trimEnd() + " " : "";
    r.onresult = (e: any) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      onChange(before.current + said.trim());
    };
    r.onerror = (e: any) => {
      if (e.error === "not-allowed") setNote("Allow the microphone for this site to speak to Buddy.");
      setListening(false);
    };
    r.onend = () => setListening(false);
    recogniser.current = r;
    r.start();
    setListening(true);
  }

  function stopSpeaking() {
    recogniser.current?.stop();
  }

  return (
    <View style={{ gap: 6 }}>
      {note ? <Text style={s.note}>{note}</Text> : null}
      <View style={s.bar}>
        {attach ? (
          <Pressable accessibilityRole="button" aria-label="Attach a photo or PDF" onPress={() => setAttaching(true)} style={s.round}>
            <Ionicons name="add" size={22} color={colors.ink} />
          </Pressable>
        ) : <View style={{ width: 8 }} />}
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={listening ? "Listening…" : placeholder}
          placeholderTextColor={colors.faint}
          style={s.input}
          multiline={multiline}
          aria-label={placeholder.replace("…", "")}
          returnKeyType="send"
          onSubmitEditing={multiline ? undefined : onSend}
          onKeyPress={(e: any) => {
            // On a keyboard, Enter sends and Shift+Enter makes a new line.
            if (multiline && Platform.OS === "web" && e.nativeEvent.key === "Enter" && !e.nativeEvent.shiftKey) {
              e.preventDefault?.();
              onSend();
            }
          }}
        />
        <Pressable accessibilityRole="button" aria-label="Send" onPress={onSend} disabled={!ready} style={[s.round, ready && s.sendReady]}>
          <Ionicons name="arrow-up" size={20} color={ready ? colors.paper : colors.ink} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          aria-label="Hold to speak"
          onPressIn={startSpeaking}
          onPressOut={stopSpeaking}
          style={[s.speak, listening && s.speaking]}
        >
          <Ionicons name="mic-outline" size={18} color={colors.paper} />
          <Text style={s.speakText}>{listening ? "Listening" : "Speak"}</Text>
        </Pressable>
      </View>

      <Modal visible={attaching} transparent animationType="slide" onRequestClose={() => setAttaching(false)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setAttaching(false)} style={s.scrim} />
        <View style={s.sheet}>
          <Text style={s.sheetTitle}>Attach a photo or PDF</Text>
          {ATTACH.map((a) => (
            <Pressable
              key={a.title}
              accessibilityRole="link"
              onPress={() => {
                setAttaching(false);
                router.push(a.href);
              }}
              style={s.option}
            >
              <View style={s.optionIcon}><Ionicons name={a.icon} size={20} color={colors.ink} /></View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.optionTitle}>{a.title}</Text>
                <Text style={s.optionAbout}>{a.about}</Text>
              </View>
              <Text style={{ fontSize: 20, color: colors.faint }}>›</Text>
            </Pressable>
          ))}
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: "row", alignItems: "center", gap: 6, padding: 5, backgroundColor: colors.paper,
    borderWidth: 1, borderColor: colors.line, borderRadius: 999,
    shadowColor: "#1A1A1A", shadowOpacity: 0.06, shadowRadius: 20, shadowOffset: { width: 0, height: 6 },
  },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  sendReady: { backgroundColor: colors.ink },
  input: { flex: 1, minWidth: 0, fontFamily: font.regular, fontSize: 16, color: colors.ink, paddingVertical: 8, paddingHorizontal: 2, maxHeight: 120 },
  speak: { height: 44, borderRadius: 999, backgroundColor: colors.red, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14 },
  speaking: { backgroundColor: colors.redDark },
  speakText: { fontFamily: font.bold, fontSize: 15, color: colors.paper },
  note: { fontFamily: font.regular, fontSize: 13, color: colors.redDark, paddingHorizontal: 8 },
  scrim: { flex: 1, backgroundColor: "rgba(26,26,26,0.35)" },
  sheet: { backgroundColor: colors.cream, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32, gap: 4 },
  sheetTitle: { fontFamily: font.heavy, fontSize: 20, color: colors.ink, paddingBottom: 8 },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  optionIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  optionTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  optionAbout: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
});
