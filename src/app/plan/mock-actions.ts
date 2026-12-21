"use server";

import { revalidatePath } from "next/cache";
import type { FullMockResult } from "@/domain/models";
import { todayISO } from "@/lib/date";
import { getWriteRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { saveFullMock } from "@/services/full-mock";

export async function saveFullMockAction(input: unknown, taskId?: string, expected?: FullMockResult, sourceSession?: string) {
  const repos = await getWriteRepositories(sourceSession);
  const { profile, onboarded } = getOnboardingState(repos);
  if (!onboarded || !profile) return { ok: false as const, error: "请先完成初始设置。" };
  const result = saveFullMock(repos, profile.id, todayISO(), input, taskId, expected);
  if (result.ok) {
    for (const path of ["/plan", "/plan/mocks", "/today", "/practice", "/progress", "/coach"]) revalidatePath(path);
    if (taskId) revalidatePath(`/practice/${taskId}`);
  }
  return result;
}
