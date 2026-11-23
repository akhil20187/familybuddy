// Everyone's profile photos, shared by every screen: when one changes, every avatar updates.
import { useEffect, useState } from "react";
import { api } from "./api";

let versions: Record<string, number> = {};
let loaded = false;
const listeners = new Set<() => void>();

export async function reloadPhotos() {
  try {
    versions = await api.photos();
  } catch {
    // Not signed in or offline: keep showing letters.
  }
  loaded = true;
  listeners.forEach((l) => l());
}

export function usePhotos() {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    if (!loaded) reloadPhotos();
    return () => {
      listeners.delete(l);
    };
  }, []);
  return versions;
}
