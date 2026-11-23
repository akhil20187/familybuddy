// Everyone in the family, for the calendar's filters, colours and "who" choices:
// people with accounts (grown-ups) plus the kids added in Me → Family.
import { useCallback, useEffect, useState } from "react";
import { api, type FamilyPerson, type Person } from "./api";
import { personColour } from "./theme";

export type Member = { name: string; colour: string; kind: "kid" | "grown-up"; className?: string; id?: string; isMe?: boolean };

export function useFamily(myId?: string) {
  const [members, setMembers] = useState<Member[]>([]);
  const [kids, setKids] = useState<FamilyPerson[]>([]);

  const load = useCallback(async () => {
    const [accounts, others] = await Promise.all([
      api.family().catch(() => [] as Person[]),
      api.people().catch(() => [] as FamilyPerson[]),
    ]);
    setKids(others);
    // Kids first, then grown-ups. The setup account called "admin" isn't a family member.
    const people = accounts.filter((p) => p.username !== "admin" && p.name.toLowerCase() !== "admin");
    setMembers([
      ...others.map((p) => ({ name: p.name, colour: p.colour, kind: p.kind, className: p.class_name, id: p.id })),
      ...people.map((p) => ({ name: p.name, colour: personColour(p.name), kind: "grown-up" as const, isMe: p.id === myId })),
    ]);
  }, [myId]);

  useEffect(() => {
    load();
  }, [load]);

  return { members, kids, reload: load };
}

/** The colour for whoever an event is for: their own colour, or ink for the whole family. */
export function colourFor(who: string[], members: Member[]) {
  if (!who.length || who.length > 1) return "#1A1A1A";
  return members.find((m) => m.name.toLowerCase() === who[0].toLowerCase())?.colour ?? "#8C887E";
}
