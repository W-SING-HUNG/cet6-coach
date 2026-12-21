"use server";

import { revalidatePath } from "next/cache";
import { isISODate, todayISO } from "@/lib/date";
import { getWriteRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { startStudyCycle } from "@/services/study-cycle";
import { setCycleDay, type CycleDayChange } from "@/services/cycle-day";
import type { IntensiveOptions } from "@/domain/study-cycle";
import { z } from "zod";

export async function startStudyCycleAction(startOn: string, expectedStartOn?: string, intensive?: IntensiveOptions, expectedCycleId?: string, sourceSession?: string) {
  const repos = await getWriteRepositories(sourceSession);
  if (typeof startOn !== "string" || (expectedStartOn !== undefined &&
      (typeof expectedStartOn !== "string" || typeof expectedCycleId !== "string"))) {
    return { ok: false as const, error: "请选择有效的开始日期。" };
  }
  const parsed = z.object({
    endOn: z.string(),
    minutes: z.number().int().min(60).max(300),
    reservedMockDates: z.array(z.string().refine(isISODate)).min(1).max(4).optional(),
  }).optional().safeParse(intensive);
  if (!parsed.success) return { ok: false as const, error: "请检查假期日期和每日学习时间。" };
  try {
    const state = getOnboardingState(repos);
    if (!state.onboarded || !state.profile) {
      return { ok: false as const, error: "请先完成初始设置。" };
    }
    const result = startStudyCycle(repos, state.profile.id, startOn, todayISO(), expectedStartOn, parsed.data, expectedCycleId);
    if (result.ok) {
      revalidatePath("/plan");
      revalidatePath("/today");
      revalidatePath("/practice");
      revalidatePath("/progress");
    }
    return result;
  } catch {
    return { ok: false as const, error: "暂时无法保存学习计划。请刷新页面后重试。" };
  }
}

export async function setCycleDayAction(input: CycleDayChange, sourceSession?: string) {
  const repos = await getWriteRepositories(sourceSession);
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) return { ok: false as const, error: "请先完成初始设置。" };
  try {
    const result = setCycleDay(repos, state.profile.id, todayISO(), input);
    if (result.ok) {
      for (const path of ["/plan", "/today", "/practice", "/progress"]) revalidatePath(path);
    }
    return result;
  } catch {
    return { ok: false as const, error: "暂时无法保存这一天的安排，请刷新后重试。" };
  }
}
