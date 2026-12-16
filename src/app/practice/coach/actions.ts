"use server";

import { revalidatePath } from "next/cache";
import { getRepositories } from "@/repositories/sqlite";
import { todayISO } from "@/lib/date";
import { getOnboardingState } from "@/services/onboarding";
import { answerCoach, type CoachAnswer } from "@/services/coach";

export async function answerCoachAction(input: CoachAnswer) {
  const repos = getRepositories();
  const { profile, onboarded } = getOnboardingState(repos);
  if (!onboarded || !profile) return { ok: false as const, error: "请先完成初始设置。" };
  const result = answerCoach(repos, profile.id, todayISO(), input);
  if (result.ok) {
    for (const path of ["/practice/coach", "/practice", "/today", "/review", "/progress"]) revalidatePath(path);
    revalidatePath(`/practice/coach/${result.view.id}`);
  }
  return result;
}
