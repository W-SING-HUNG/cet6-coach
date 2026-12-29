import { addDays } from "@/lib/date";
import type { CoachPhase } from "./coach";

type Dated = { dueOn: string };
type Source = "notes" | "reading" | "lessons" | "exercises";
type Schedule = {
  notes: readonly { dueOn: string | null; journal?: boolean; restGrace?: boolean; complete: boolean }[];
  reading: { due: readonly Dated[]; upcoming: readonly Dated[] };
  lessons: readonly { phase: CoachPhase; state?: { dueOn: string | null } }[];
  exercises: readonly Dated[];
};

/** One count per scheduled item. Optional checks and unfinished lessons have separate entry points. */
export function reviewOutlook(today: string, schedule: Schedule) {
  const days = Array.from({ length: 7 }, (_, index) => ({
    date: addDays(today, index), total: 0, notes: 0, reading: 0, lessons: 0, exercises: 0,
  }));
  const byDate = new Map(days.map(day => [day.date, day]));
  const summary: { overdue: number; nextDate: string | null } = { overdue: 0, nextDate: null };
  function mark(source: Source, date?: string | null, deferred = false) {
    if (!date) return;
    if (date < today && !deferred) summary.overdue++;
    if (date > today && (!summary.nextDate || date < summary.nextDate)) summary.nextDate = date;
    const day = date <= today ? days[0] : byDate.get(date);
    if (day) {
      day[source]++;
      day.total++;
    }
  }
  for (const item of schedule.notes) if (!item.journal && !item.complete) mark("notes", item.dueOn, item.restGrace);
  for (const item of schedule.reading.due) mark("reading", item.dueOn);
  for (const item of schedule.reading.upcoming) mark("reading", item.dueOn);
  for (const item of schedule.lessons) {
    if (item.phase === "due" || item.phase === "waiting") mark("lessons", item.state?.dueOn);
  }
  for (const item of schedule.exercises) mark("exercises", item.dueOn);
  return { days, ...summary };
}

export type ReviewSchedule = ReturnType<typeof reviewOutlook>;
