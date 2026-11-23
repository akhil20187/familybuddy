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

/** Pick a photo for someone's profile. On the web it is shrunk to a small JPG before sending. */
export async function pickPhoto(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: ["image/jpeg", "image/png", "image/webp"], copyToCacheDirectory: true });
  if (result.canceled || !result.assets?.length) return null;
  const a = result.assets[0];
  const file = (a as { file?: File }).file;
  if (Platform.OS === "web" && file) {
    const small = await shrink(file).catch(() => file);
    return { name: small.name, mimeType: small.type, file: small, uri: a.uri };
  }
  return { name: a.name, mimeType: a.mimeType ?? "", file, uri: a.uri };
}

async function shrink(file: File, longest = 512): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((done, fail) => {
      const i = new window.Image();
      i.onload = () => done(i);
      i.onerror = fail;
      i.src = url;
    });
    const scale = Math.min(1, longest / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!blob) return file;
    return new File([blob], "photo.jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(url);
  }
}
