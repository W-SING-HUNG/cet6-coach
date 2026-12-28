import { addDays, formatISODate } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";

export type Activity = { date: string; minutes: number; tasksCompleted: number; sessions: number };

// The standard progress screen and the extended report count the same records.
export function learningActivity(repos: Repositories, profileId: string, today: string): Activity[] {
  const readingDays = new Map(repos.expert.readingActivity(profileId, addDays(today, -27), today)
    .map(day => [day.date, day]));
  return repos.records.getActivity(profileId, 28, today).map(day => {
    const reading = readingDays.get(day.date);
    return {
      ...day,
      minutes: day.minutes + (reading?.minutes ?? 0),
      sessions: day.sessions + (reading?.sessions ?? 0),
    };
  });
}

export function summarizeActivity(days: Activity[]) {
  return days.reduce((totals, day) => ({
    minutes: totals.minutes + day.minutes,
    tasks: totals.tasks + day.tasksCompleted,
    sessions: totals.sessions + day.sessions,
    active: totals.active + Number(day.sessions > 0),
  }), { minutes: 0, tasks: 0, sessions: 0, active: 0 });
}

export function fourWeeks(days: Activity[], createdAt: string, due: number) {
  const start = formatISODate(new Date(createdAt));
  const weeks = Array.from({ length: 4 }, (_, i) => {
    const rows = days.slice(i * 7, i * 7 + 7);
    const n = rows.filter(day => day.date >= start).length;
    return { from: rows[0].date, to: rows[6].date, observed: n, ...summarizeActivity(rows) };
  });
  const [previous, current] = weeks.slice(2);
  const diff = previous.observed === 7 && current.observed === 7 && previous.sessions > 0
    ? current.minutes - previous.minutes : null;
  const summary = summarizeActivity(days);
  const advice = due > 0
    ? "有 " + due + " 条复习笔记到期。下次学习先遮住解释，试着说出原来的错因，再对照笔记。"
    : !current.sessions ? "近 7 天还没有训练记录。下个学习日从「今日」完成一项练习，做完再记录用时。"
    : current.active === 1 && current.sessions > 1
      ? "近 7 天的训练集中在同一天。下次可以把一项复盘留到下个学习日，先凭记忆重做。"
      : "近 7 天有 " + current.active + " 天留下练习。下次用一组未做过的同类题，检验上次总结的方法能否独立用出来。";
  return { weeks, summary, diff, current, advice };
}
