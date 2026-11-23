// The family's name ("Sharma"), shown as "Sharma Buddy". Shared by every screen, so changing it
// in Me updates the header everywhere at once.
import { useEffect, useState } from "react";
import { api } from "./api";

let current = "";
let loaded: Promise<void> | null = null;
const listeners = new Set<(name: string) => void>();

function set(name: string) {
  current = name;
  listeners.forEach((l) => l(name));
}

export function useFamilyName() {
  const [name, setName] = useState(current);
  useEffect(() => {
    listeners.add(setName);
    loaded ??= api.familyName().then((r) => set(r.name), () => { loaded = null; });
    return () => {
      listeners.delete(setName);
    };
  }, []);
  return name;
}

/** "Sharma Buddy", or "FamilyBuddy" before a name is set. */
export const brand = (name: string) => (name ? `${name} Buddy` : "FamilyBuddy");

export async function saveFamilyName(name: string) {
  const saved = await api.setFamilyName(name);
  set(saved.name);
  return saved.name;
}
