"use server";

import { todayISO } from "@/lib/date";
import { getWriteRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getPlannedReadingReview } from "@/services/plan";
import { submitReadingRetest, type ReadingRetestResult } from "@/services/reading-retest";

type SubmitResult =
  | (Extract<ReadingRetestResult, { ok: true }> & { nextItemId: string | null; plannedFinished: boolean })
  | Extract<ReadingRetestResult, { ok: false }>;

export async function submitReadingRetestAction(
  input: { itemId: string; attemptKey: string; choiceId: string; taskId?: string },
  sourceSession?: string,
): Promise<SubmitResult> {
  const repos = await getWriteRepositories(sourceSession);
  if (
    typeof input?.itemId !== "string" || !input.itemId ||
    typeof input.choiceId !== "string" || !input.choiceId
  ) {
    return { ok: false, error: "请先选择一个答案。" };
  }
  if (input.taskId !== undefined && (typeof input.taskId !== "string" || !input.taskId)) {
    return { ok: false, error: "这项复做安排已变更。请回到今日计划。" };
  }

  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) {
    return { ok: false, error: "请先完成初始设置。" };
  }

  const profileId = state.profile.id;
  const today = todayISO();
  const { taskId } = input;
  // 复做页保留本次反馈，动态渲染的复习队列会在返回时载入最新安排。
  return repos.transaction(() => {
    if (taskId !== undefined) {
      const review = getPlannedReadingReview(repos, profileId, taskId, today);
      if (!review?.pending.some(({ id }) => id === input.itemId)) {
        return { ok: false, error: "这道题已不在今日复做安排中。请返回查看最新任务。" };
      }
    }
    const result = submitReadingRetest(repos, profileId, input, today);
    if (!result.ok) return result;

    const updated = taskId === undefined
      ? null
      : getPlannedReadingReview(repos, profileId, taskId, today);
    return {
      ...result,
      nextItemId: updated?.pending[0]?.id ?? null,
      plannedFinished: updated?.task.status === "completed",
    };
  });
}
