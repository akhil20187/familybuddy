// The "Add or ask…" bar from the designs (F-Parent, F-Chat): + to attach a photo or PDF,
// the text box, send, and a red Speak button (tap to talk, tap again to stop; your words fill the box).
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, type Href } from "expo-router";
import { useRef, useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { api } from "./api";
import { colors, font } from "./theme";

/** Whether Speak uses Sarvam (chosen in Me → AI model), asked once per visit. */
let sarvamMode: Promise<boolean> | null = null;
const useSarvam = () => (sarvamMode ??= api.voiceMode().then((r) => r.sarvam, () => false));
const SARVAM_MOST_MS = 30_000; // Sarvam takes up to 30 seconds at a time

/** The browser can record sound (to send to Sarvam). */
const canRecord = () =>
  Platform.OS === "web" && typeof window !== "undefined" && typeof (window as any).MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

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

/** Ask the browser for one file (web only). */
function pickFile(onPicked: (file: File) => void) {
  if (Platform.OS !== "web") return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.txt";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) onPicked(file);
  };
  input.click();
}

export function Composer({ value, onChange, onSend, placeholder = "Add or ask…", busy, multiline, attach = true, onFile }: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  placeholder?: string;
  busy?: boolean;
  multiline?: boolean;
  /** The + button's grown-up uploads (calendar, timetable, papers). */
  attach?: boolean;
  /** Send a file into this chat (grown-ups and kids). Adds "A file for Buddy" to the + button. */
  onFile?: (file: File) => void;
}) {
  const [attaching, setAttaching] = useState(false);
  const [listening, setListening] = useState(false);
  const [writing, setWriting] = useState(false);
  const recorder = useRef<any>(null);
  // Tapped to stop before the microphone was ready: stop as soon as it starts.
  const released = useRef(false);
  const [note, setNote] = useState("");
  const recogniser = useRef<any>(null);
  const before = useRef("");
  const ready = Boolean(value.trim()) && !busy;

  async function startSpeaking() {
    released.current = false;
    setNote("");
    before.current = value ? value.trimEnd() + " " : "";
    if (canRecord() && (await useSarvam())) return startRecording();
    browserSpeech();
  }

  /** Record until Speak is tapped again (or 30 seconds); then Sarvam turns it into text in the box. */
  async function startRecording() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setNote("Allow the microphone for this site to speak to Buddy.");
      return;
    }
    const Recorder = (window as any).MediaRecorder;
    const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => Recorder.isTypeSupported?.(t));
    const rec = new Recorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e: any) => e.data?.size && chunks.push(e.data);
    const limit = setTimeout(() => rec.state === "recording" && rec.stop(), SARVAM_MOST_MS);
    rec.onstop = async () => {
      clearTimeout(limit);
      stream.getTracks().forEach((t) => t.stop());
      setListening(false);
      const kind = rec.mimeType || type || "audio/webm";
      const audio = new Blob(chunks, { type: kind });
      if (audio.size < 2_000) return setNote("Didn't hear anything. Tap Speak, talk, then tap again to stop.");
      setWriting(true);
      try {
        const { text } = await api.transcribe(audio, kind.includes("mp4") ? "speech.m4a" : "speech.webm");
        if (text) onChange(before.current + text);
        else setNote("Didn't catch that. Try again a little closer.");
      } catch (problem) {
        const p = problem as { message: string; body?: { useBrowser?: boolean } };
        if (p.body?.useBrowser) sarvamMode = Promise.resolve(false); // Sarvam was switched off: use the browser next time
        setNote(p.message);
      } finally {
        setWriting(false);
      }
    };
    recorder.current = rec;
    rec.start();
    setListening(true);
    if (released.current) rec.stop();
  }

  function browserSpeech() {
    const Speech = speechRecognition();
    if (!Speech) {
      setNote("Speaking isn't available in this browser. Try Chrome or Safari, or type instead.");
      return;
    }
    const r = new Speech();
    r.lang = navigator.language || "en-IN";
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e: any) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      onChange(before.current + said.trim());
    };
    r.onerror = (e: any) => {
      // Say why instead of quietly stopping.
      const why: Record<string, string> = {
        "not-allowed": "Allow the microphone for this site to speak to Buddy (the lock or mic icon by the address).",
        "service-not-allowed": "This browser won't let the page use speech. Try Chrome or Safari, or type instead.",
        "audio-capture": "No microphone was found.",
        "network": "Speech needs the internet. Check the connection and try again.",
        "no-speech": "Didn't hear anything. Tap Speak and talk.",
      };
      if (e.error !== "aborted") setNote(why[e.error] ?? "Speaking didn't work this time. Try again, or type instead.");
      setListening(false);
    };
    r.onend = () => setListening(false);
    recogniser.current = r;
    try {
      r.start();
    } catch {
      return setNote("Speaking didn't start. Try again, or type instead.");
    }
    setListening(true);
  }

  function stopSpeaking() {
    released.current = true;
    recogniser.current?.stop();
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  return (
    <View style={{ gap: 6 }}>
      {note ? <Text style={s.note}>{note}</Text> : null}
      <View style={s.bar}>
        {attach || onFile ? (
          <Pressable accessibilityRole="button" aria-label="Attach a file" onPress={() => setAttaching(true)} style={s.round}>
            <Ionicons name="add" size={22} color={colors.ink} />
          </Pressable>
        ) : <View style={{ width: 8 }} />}
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={listening ? "Listening…" : writing ? "Writing it down…" : placeholder}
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
          aria-label={listening ? "Stop speaking" : "Speak"}
          aria-pressed={listening}
          // Tap to start, tap again to stop (also stops by itself after a while).
          onPress={() => (listening ? stopSpeaking() : writing ? undefined : startSpeaking())}
          style={[s.speak, listening && s.speaking]}
        >
          <Ionicons name={listening ? "stop" : "mic-outline"} size={18} color={colors.paper} />
          <Text style={s.speakText}>{listening ? "Tap to stop" : writing ? "Writing…" : "Speak"}</Text>
        </Pressable>
      </View>

      <Modal visible={attaching} transparent animationType="slide" onRequestClose={() => setAttaching(false)}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={() => setAttaching(false)} style={s.scrim} />
        <View style={s.sheet}>
          <Text style={s.sheetTitle}>Attach a file</Text>
          {onFile ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setAttaching(false);
                pickFile(onFile);
              }}
              style={s.option}
            >
              <View style={s.optionIcon}><Ionicons name="attach-outline" size={20} color={colors.ink} /></View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.optionTitle}>A file for Buddy</Text>
                <Text style={s.optionAbout}>A photo, video, PDF or document — it stays in this chat</Text>
              </View>
              <Text style={{ fontSize: 20, color: colors.faint }}>›</Text>
            </Pressable>
          ) : null}
          {(attach ? ATTACH : []).map((a) => (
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
  sheetTitle: { fontFamily: font.display, fontSize: 20, color: colors.ink, paddingBottom: 8 },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  optionIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  optionTitle: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  optionAbout: { fontFamily: font.regular, fontSize: 13, color: colors.meta },
});
