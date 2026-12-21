// A PDF or picture, shown inside Buddy with a Close button at the top, so you can always get back.
// Before this, a file opened over the whole app (in the home-screen app there's no browser bar),
// and the only way out was to shut Buddy and open it again.
//
// Opened as /view?src=/api/...&name=...&kind=pdf|image. Only files from this family server open here.
// PDFs are drawn page by page with PDF.js (copied into public/pdfjs when the app is installed),
// because phone browsers can't show a PDF inside a page on their own.
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams } from "expo-router";
import { createElement, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { fileUrl } from "@/lib/api";
import { colors, font } from "@/lib/theme";

/** Only our own server's files: never a link from somewhere else. */
const ownFile = (src: unknown): src is string => typeof src === "string" && /^\/api\/[\w\-./?=&%]+$/.test(src) && !src.includes("..");

function close() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

/** Save the file to the phone or computer without leaving Buddy. */
function save(url: string, name: string) {
  if (Platform.OS !== "web") return;
  const a = document.createElement("a");
  a.href = url;
  a.download = name || "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export default function View_() {
  const params = useLocalSearchParams<{ src?: string; name?: string; kind?: string }>();
  const src = ownFile(params.src) ? params.src : null;
  const name = typeof params.name === "string" && params.name ? params.name : "File";
  const kind = params.kind === "image" ? "image" : "pdf";
  const url = src ? fileUrl(src) : "";
  const [zoom, setZoom] = useState(1);

  // The phone's own back (Android's back gesture) goes back as usual; Escape on a computer closes it too.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <SafeAreaView style={s.page} edges={["top", "left", "right", "bottom"]}>
      <View style={s.bar}>
        <Pressable accessibilityRole="button" aria-label="Close" onPress={close} style={s.close} hitSlop={8}>
          <Ionicons name="close" size={22} color={colors.ink} />
          <Text style={s.closeText}>Close</Text>
        </Pressable>
        <Text style={s.name} numberOfLines={1}>{name}</Text>
        {src && kind === "pdf" ? (
          <>
            <Pressable accessibilityRole="button" aria-label="Smaller" disabled={zoom <= 1} onPress={() => setZoom((z) => Math.max(1, z - 0.5))} style={s.icon} hitSlop={6}>
              <Ionicons name="remove" size={20} color={zoom <= 1 ? colors.faint : colors.ink} />
            </Pressable>
            <Pressable accessibilityRole="button" aria-label="Bigger" disabled={zoom >= 3} onPress={() => setZoom((z) => Math.min(3, z + 0.5))} style={s.icon} hitSlop={6}>
              <Ionicons name="add" size={20} color={zoom >= 3 ? colors.faint : colors.ink} />
            </Pressable>
          </>
        ) : null}
        {src ? (
          <Pressable accessibilityRole="button" aria-label={`Save ${name}`} onPress={() => save(url, name)} style={s.icon} hitSlop={6}>
            <Ionicons name="download-outline" size={20} color={colors.ink} />
          </Pressable>
        ) : null}
      </View>
      {!src ? (
        <Problem text="This file can't be opened here." />
      ) : kind === "image" ? (
        <Image source={{ uri: url }} style={{ flex: 1 }} resizeMode="contain" accessibilityLabel={name} />
      ) : (
        <PdfPages url={url} name={name} zoom={zoom} />
      )}
    </SafeAreaView>
  );
}

function Problem({ text, url, name }: { text: string; url?: string; name?: string }) {
  return (
    <View style={s.problem}>
      <Text style={s.problemText}>{text}</Text>
      {url ? (
        <Pressable accessibilityRole="button" onPress={() => save(url, name ?? "")}>
          <Text style={s.link}>Save it to this device instead</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type PdfJs = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfJs> | null = null;
/** Load PDF.js from /pdfjs the first time a PDF is opened (it's big, so not part of the app itself). */
function loadPdfJs() {
  pdfjs ??= (new Function("u", "return import(u)")("/pdfjs/pdf.js") as Promise<PdfJs>).then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.js";
    return lib;
  });
  pdfjs.catch(() => (pdfjs = null)); // try again next time
  return pdfjs;
}

function PdfPages({ url, name, zoom }: { url: string; name: string; zoom: number }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    if (Platform.OS !== "web") return;
    let doc: PDFDocumentProxy | null = null;
    let task: { destroy(): Promise<void> } | null = null;
    let stopped = false;
    let observer: IntersectionObserver | null = null;
    (async () => {
      try {
        const lib = await loadPdfJs();
        const loading = lib.getDocument({
          url,
          withCredentials: true,
          cMapUrl: "/pdfjs/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/pdfjs/standard_fonts/",
          wasmUrl: "/pdfjs/wasm/",
        });
        task = loading;
        doc = await loading.promise;
        const holder = box.current;
        if (stopped || !holder) return;
        holder.replaceChildren();
        const width = Math.max(200, holder.clientWidth - 24) * zoom;
        // Phones can't hold many big pictures at once, so only pages near the screen are drawn.
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const drawn = new Map<HTMLCanvasElement, boolean>();
        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const canvas = entry.target as HTMLCanvasElement;
              const n = Number(canvas.dataset.page);
              if (entry.isIntersecting && !drawn.get(canvas)) {
                drawn.set(canvas, true);
                doc!.getPage(n).then((page) => {
                  if (stopped || !drawn.get(canvas)) return;
                  const base = page.getViewport({ scale: 1 });
                  const viewport = page.getViewport({ scale: (width * ratio) / base.width });
                  canvas.width = Math.floor(viewport.width);
                  canvas.height = Math.floor(viewport.height);
                  return page.render({ canvas, viewport }).promise;
                }).catch(() => drawn.set(canvas, false));
              } else if (!entry.isIntersecting && drawn.get(canvas)) {
                drawn.set(canvas, false);
                canvas.width = 0; // let the phone have the memory back; drawn again when scrolled to
              }
            }
          },
          { root: holder, rootMargin: "150% 0px" },
        );
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          if (stopped) return;
          const base = page.getViewport({ scale: 1 });
          const canvas = document.createElement("canvas");
          canvas.dataset.page = String(n);
          canvas.setAttribute("aria-label", `${name}, page ${n} of ${doc.numPages}`);
          Object.assign(canvas.style, {
            display: "block",
            width: `${width}px`,
            height: `${(width * base.height) / base.width}px`,
            margin: "0 auto 12px",
            background: "#fff",
            boxShadow: "0 1px 4px rgba(0,0,0,0.12)",
          });
          holder.appendChild(canvas);
          observer.observe(canvas);
          if (n === 1) setState("ready");
        }
      } catch {
        if (!stopped) setState("failed");
      }
    })();
    return () => {
      stopped = true;
      observer?.disconnect();
      task?.destroy();
    };
  }, [url, zoom]);

  if (Platform.OS !== "web") return <Problem text="PDFs open in the web app." />;
  return (
    <View style={{ flex: 1 }}>
      {createElement("div", {
        ref: box,
        style: { flex: 1, overflow: "auto", padding: 12, WebkitOverflowScrolling: "touch", display: state === "failed" ? "none" : "block" },
      })}
      {state === "loading" ? (
        <View style={s.overlay}>
          <ActivityIndicator color={colors.red} />
        </View>
      ) : null}
      {state === "failed" ? <Problem text="Buddy couldn't show this PDF." url={url} name={name} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.fill },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.paper,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  close: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.fill },
  closeText: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  name: { flex: 1, fontFamily: font.medium, fontSize: 15, color: colors.ink, textAlign: "center" },
  icon: { padding: 8, borderRadius: 999 },
  overlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  problem: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  problemText: { fontFamily: font.regular, fontSize: 16, color: colors.meta, textAlign: "center" },
  link: { fontFamily: font.medium, fontSize: 16, color: colors.redText },
});
