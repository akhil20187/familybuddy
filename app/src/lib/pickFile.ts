// Pick a PDF or photo and wrap it for upload. Works on the web app now and in the phone app later.
import * as DocumentPicker from "expo-document-picker";
import { Platform } from "react-native";

export type PickedFile = { name: string; mimeType: string; file?: File; uri: string };

export async function pickPdfOrPhoto(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.length) return null;
  const a = result.assets[0];
  return { name: a.name, mimeType: a.mimeType ?? "", file: (a as { file?: File }).file, uri: a.uri };
}

export function formWith(file: PickedFile, extra: Record<string, string> = {}) {
  const form = new FormData();
  if (Platform.OS === "web" && file.file) form.append("file", file.file, file.name);
  else form.append("file", { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  return form;
}
