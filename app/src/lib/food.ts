// Food in school, shared by the grown-ups' page, Today, and the kids' iPad.
import { useCallback, useEffect, useState } from "react";
import { api, type FoodDay, type FoodWeek } from "./api";
import { addDays, fromIso } from "./dates";

export const SCHOOL_DAYS = 6; // Mon–Sat

/** The menu for the week starting on this Monday, and a way to load it again. */
export function useFoodWeek(monday: string) {
  const [week, setWeek] = useState<FoodWeek | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setWeek(await api.food(monday, addDays(monday, SCHOOL_DAYS - 1)));
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }, [monday]);
  useEffect(() => {
    load();
  }, [load]);
  return { week, error, reload: load };
}

/** "18 – 23 Nov" */
export function weekRange(monday: string) {
  const end = addDays(monday, SCHOOL_DAYS - 1);
  const a = fromIso(monday), b = fromIso(end);
  const month = (d: Date) => d.toLocaleDateString(undefined, { month: "short" });
  return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${month(b)}` : `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)}`;
}

/** "Poha · Rajma rice" */
export function shortMenu(day?: FoodDay) {
  return day ? [day.breakfast, day.lunch].filter(Boolean).join(" · ") : "";
}

/** The next school day from `from` (today or later) that has food on the menu. */
export function nextFoodDay(days: Record<string, FoodDay>, from: string) {
  return Object.keys(days).filter((d) => d >= from).sort()[0] ?? null;
}
