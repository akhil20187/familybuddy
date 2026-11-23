// Each child's school timetable, for the Month and Day screens' "Aarav · School" rows.
import { useCallback, useEffect, useState } from "react";
import { api, type CalEvent, type Period, type TimetableInfo } from "./api";
import { niceTime, weekdayKey } from "./dates";

export function useTimetables(kidNames: string[]) {
  const [byKid, setByKid] = useState<Record<string, TimetableInfo>>({});
  const key = kidNames.join("|");
  const load = useCallback(async () => {
    const names = key ? key.split("|") : [];
    const found = await Promise.all(names.map((n) => api.timetable(n).catch(() => null)));
    setByKid(Object.fromEntries(names.map((n, i) => [n, found[i]]).filter(([, t]) => t)));
  }, [key]);
  useEffect(() => {
    load();
  }, [load]);
  return { byKid, reload: load };
}

/** A child's periods on a date ([] on Sunday or with no timetable). */
export function periodsOn(info: TimetableInfo | undefined, date: string): Period[] {
  const day = weekdayKey(date);
  if (!info || day === "sun") return [];
  return info.week[day] ?? [];
}

/** A school holiday that covers this date for this child (from the school calendar), if any. */
export function holidayOn(events: CalEvent[], kid: string, date: string) {
  return events.find(
    (e) => e.school && e.tag === "Holiday" && (!e.who.length || e.who.includes(kid)) && e.date <= date && (e.end_date || e.date) >= date,
  );
}

/** "8:00 am – 3:30 pm · 11 periods" */
export function schoolSummary(periods: Period[]) {
  if (!periods.length) return "";
  const last = periods[periods.length - 1];
  return `${niceTime(periods[0].start)} – ${niceTime(last.end || last.start)} · ${periods.length} periods`;
}

/** Things to bring on a date: from periods that say "bring …". */
export function bringList(periods: Period[]) {
  return [...new Set(periods.map((p) => p.bring).filter((b): b is string => Boolean(b)))];
}
