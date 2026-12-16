import { z } from "zod";
import { mockSchedule } from "@/domain/intensive-plan";
import { cycleAvailability } from "@/domain/study-cycle";
import { isISODate } from "@/lib/date";
import { availableMinutesSchema } from "@/lib/validation";
import type { Repositories } from "@/repositories/ports";
import { completedPlanMinutes, ensurePlan } from "./plan";
import { cycleCalendar } from "./cycle-training";

const dayChange = z.object({
  cycleId: z.string().min(1),
  date: z.string().refine(isISODate),
  minutes: availableMinutesSchema.nullable(),
  expectedMinutes: availableMinutesSchema.nullable(),
});

export type CycleDayChange = z.infer<typeof dayChange>;

/** 未来只预留时间。题目和练习顺序等到当天，按最新错题、成绩和实际进度决定。 */
export function setCycleDay(
  repos: Repositories, profileId: string, today: string, raw: unknown,
): { ok: true } | { ok: false; error: string } {
  const parsed = dayChange.safeParse(raw);
  if (!parsed.success || !isISODate(today)) {
    return { ok: false, error: "请选择日期，时间请填 0 至 600 之间的整数分钟。" };
  }
  const { cycleId, date, minutes, expectedMinutes } = parsed.data;
  return repos.transaction(() => {
    const profile = repos.learner.getProfile();
    const cycle = repos.studyCycles.getLatest(profileId);
    if (!profile || profile.id !== profileId || !cycle?.intensiveMinutes || cycle.id !== cycleId ||
        date < cycle.startOn || date > cycle.endOn) {
      return { ok: false, error: "日期不在当前寒假计划内，请刷新后再选择。" };
    }
    if (date <= today || repos.plan.getPlan(profileId, date)) {
      return { ok: false, error: "只能提前安排未来的学习日。今天的时间请在「今日」调整。" };
    }
    const availability = cycleAvailability(date, profile.preferences, cycle.intensiveMinutes);
    if (availability.restReason === "lunar-new-year") {
      return { ok: false, error: "春节初一固定休息，请选择其他日期。" };
    }
    const saved = repos.studyCycles.listDayOverrides(profileId, cycleId).find((entry) => entry.date === date);
    const current = saved?.minutes ?? null;
    if (minutes === current) return { ok: true };
    if (current !== expectedMinutes) {
      return { ok: false, error: "这天的时间已在别处修改，请刷新后核对。" };
    }
    repos.studyCycles.setDayOverride(profileId, cycleId, date, minutes);
    // 未来空档改变可能使今天成为唯一能排下验收的日期，日计划与阶段安排必须一起保存。
    const plan = cycle.startOn <= today ? repos.plan.getPlan(profileId, today) : null;
    if (plan?.availableMinutes) {
      const calendar = cycleCalendar(repos, cycle, today, profile.preferences);
      const results = repos.studyCycles.listMocks(profileId).filter((item) => item.cycleId === cycleId);
      const used = completedPlanMinutes(repos, profileId, plan);
      const required = mockSchedule(calendar, today, results, used, repos.learner.getGoal(profileId)?.targetScore)
        .some((slot) => slot.date === today && !slot.recorded);
      const scheduled = plan.tasks.some((task) => task.contentRef?.contentType === "guided_drill" &&
        task.contentRef.contentId === "mock" && (task.status === "pending" || task.status === "in_progress"));
      if (required !== scheduled) ensurePlan(repos, profileId, today, { force: true });
    }
    return { ok: true };
  });
}
