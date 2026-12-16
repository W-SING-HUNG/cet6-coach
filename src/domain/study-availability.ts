import type { StudyPreferences } from "@/domain/models";
import type { ISODate } from "@/domain/types";
import { parseISODate, weekdayOf } from "@/lib/date";

export const DEFAULT_WEEKLY_REST_DAY = 0;

export const STUDY_REST_LABELS = {
  "lunar-new-year": "春节初一",
  "scheduled-rest": "提前安排的休息日",
  "weekly-rest": "每周固定休息日",
  "regular-rest": "常规时间为 0 分钟",
} as const;

export type StudyRestReason = keyof typeof STUDY_REST_LABELS;

const chineseCalendar = new Intl.DateTimeFormat("en-u-ca-chinese", {
  timeZone: "Asia/Shanghai",
  month: "numeric",
  day: "numeric",
});

function isLunarNewYear(date: ISODate): boolean {
  // ICU in the supported Node 24 runtime places the new moon one civil day late in 2027.
  // See the Hong Kong Observatory Gregorian–Lunar calendar conversion table for 2027.
  if (date.startsWith("2027-")) return date === "2027-02-06";

  const parts = chineseCalendar.formatToParts(parseISODate(date));
  const month = parts.find(({ type }) => type === "month")?.value;
  const day = parts.find(({ type }) => type === "day")?.value;
  return month === "1" && day === "1";
}

export function studyAvailability(
  date: ISODate,
  preferences: StudyPreferences,
): { minutes: number; restReason: StudyRestReason | null } {
  if (isLunarNewYear(date)) return { minutes: 0, restReason: "lunar-new-year" };
  if (preferences.restDates?.includes(date)) return { minutes: 0, restReason: "scheduled-rest" };

  const weekday = weekdayOf(date);
  const weeklyRestDay = preferences.weeklyRestDay === undefined ? DEFAULT_WEEKLY_REST_DAY : preferences.weeklyRestDay;
  if (weekday === weeklyRestDay) return { minutes: 0, restReason: "weekly-rest" };

  const minutes = weekday === 0 || weekday === 6 ? preferences.weekendMinutes : preferences.weekdayMinutes;
  return { minutes, restReason: minutes === 0 ? "regular-rest" : null };
}
