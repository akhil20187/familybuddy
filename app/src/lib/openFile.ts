// Opening a file from the family server. PDFs and pictures open inside Buddy (the /view screen,
// with a Close button); anything else is saved to the device. Nothing replaces the app itself:
// in the home-screen app there's no browser bar, so a file opened over Buddy had no way back.
import { router } from "expo-router";
import { Linking, Platform } from "react-native";
import { fileUrl } from "@/lib/api";

/** `path` is the server path, such as /api/files/12. */
export function openFile(path: string, name: string, mime: string) {
  const kind = mime === "application/pdf" || mime === "pdf" ? "pdf" : /^image\//.test(mime) || mime === "photo" ? "image" : null;
  if (Platform.OS !== "web") return void Linking.openURL(fileUrl(path));
  if (kind) return router.push({ pathname: "/view", params: { src: path, name, kind } });
  const a = document.createElement("a");
  a.href = fileUrl(path);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
