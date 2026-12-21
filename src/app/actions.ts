"use server";

import { revalidatePath } from "next/cache";
import { getWriteRepositories } from "@/lib/study-request";
import { completeOnboarding, updateDisplayName, updateGoal, updatePreferences } from "@/services/onboarding";
import { gradeSession, startDiagnostic, submitDiagnostic } from "@/services/diagnostic";
import { ensurePlan, setAvailableMinutes } from "@/services/plan";
import { submitTask, type SubmissionFeedback } from "@/services/practice";
import {
  firstIssueMessage,
  onboardingSchema,
  settingsGoalSchema,
  settingsPreferencesSchema,
} from "@/lib/validation";
import { todayISO } from "@/lib/date";
import type { ActionResult, DiagnosticAnswerInput, TaskAnswerInput } from "@/types/actions";
import type { OnboardingFormValues } from "@/lib/validation";
import type { StudyPreferences } from "@/domain/models";

/**
 * Server Actions —— 唯一的写入入口。
 *
 * 每个 action 只做三件事：校验 → 调用 service → 使缓存失效。
 * 业务逻辑一律不写在这里，因为脚本与测试无法通过 HTTP 复用 action。
 */

function revalidateAll() {
  revalidatePath("/today");
  revalidatePath("/coach");
  revalidatePath("/plan");
  revalidatePath("/practice");
  revalidatePath("/diagnostic");
  revalidatePath("/progress");
  revalidatePath("/settings");
  revalidatePath("/onboarding");
}

export async function submitOnboardingAction(
  values: OnboardingFormValues,
  sourceSession?: string,
): Promise<ActionResult<{ profileId: string }>> {
  const repos = await getWriteRepositories(sourceSession);
  const parsed = onboardingSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }
  if (parsed.data.examCountdownPaused === false && parsed.data.examDate < todayISO()) {
    return { ok: false, error: "请选择今天或未来的考试日期，日期待定时可先开始学习。" };
  }
  try {
    const result = completeOnboarding(repos, parsed.data);
    if (!result.ok) return { ok: false, error: result.error };
    revalidateAll();
    return { ok: true, data: { profileId: result.profile.id } };
  } catch (error) {
    return { ok: false, error: `保存失败：${(error as Error).message}` };
  }
}

export async function updateDisplayNameAction(name: string, sourceSession?: string): Promise<ActionResult> {
  const repos = await getWriteRepositories(sourceSession);
  const value = onboardingSchema.shape.displayName.safeParse(name);
  if (!value.success) return { ok: false, error: firstIssueMessage(value.error) };
  try {
    if (!updateDisplayName(repos, value.data)) return { ok: false, error: "请先完成学习设置。" };
    revalidatePath("/account");
    revalidatePath("/settings");
    revalidatePath("/today");
    return { ok: true, data: undefined };
  } catch {
    return { ok: false, error: "未能保存称呼，请稍后重试。" };
  }
}

export async function startDiagnosticAction(sourceSession?: string): Promise<ActionResult<{ sessionId: string }>> {
  const repos = await getWriteRepositories(sourceSession);
  const profileId = repos.learner.getProfile()?.id;
  if (!profileId) return { ok: false, error: "请先完成 onboarding。" };
  try {
    const session = startDiagnostic(repos, profileId);
    revalidatePath("/diagnostic");
    return { ok: true, data: { sessionId: session.id } };
  } catch (error) {
    return { ok: false, error: `无法开始诊断：${(error as Error).message}` };
  }
}

export async function submitDiagnosticAction(input: {
  sessionId: string;
  answers: DiagnosticAnswerInput[];
}, sourceSession?: string): Promise<ActionResult<{ sessionId: string }>> {
  const repos = await getWriteRepositories(sourceSession);
  const profileId = repos.learner.getProfile()?.id;
  if (!profileId) return { ok: false, error: "请先完成 onboarding。" };

  try {
    const result = repos.transaction(() => {
      const submitted = submitDiagnostic(repos, input);
      if (!submitted.ok) return submitted;

      // 提交成功时，诊断和随后显示的今日计划都必须已经保存。
      ensurePlan(repos, profileId, todayISO(), { generatedBy: "diagnostic_initial" });
      return submitted;
    });
    if (!result.ok) return { ok: false, error: result.error };

    revalidateAll();
    return { ok: true, data: { sessionId: result.sessionId } };
  } catch (error) {
    return { ok: false, error: `提交失败：${(error as Error).message}` };
  }
}

/** 重新计算诊断结论（规则更新后用于刷新画像，不新增作答）。 */
export async function regradeDiagnosticAction(sourceSession?: string): Promise<ActionResult<undefined>> {
  const repos = await getWriteRepositories(sourceSession);
  const profileId = repos.learner.getProfile()?.id;
  if (!profileId) return { ok: false, error: "请先完成 onboarding。" };
  const profile = repos.skillProfile.get(profileId);
  if (!profile?.basedOnDiagnosticId) return { ok: false, error: "还没有可重新计算的诊断结果。" };
  gradeSession(repos, profile.basedOnDiagnosticId);
  revalidateAll();
  return { ok: true, data: undefined };
}

/** 用户调整今天可用时间 → 计划重排。 */
export async function setTodayMinutesAction(
  minutes: number | null, expected: { date: string; minutes: number },
  sourceSession?: string,
): Promise<ActionResult<{ plannedMinutes: number }>> {
  const repos = await getWriteRepositories(sourceSession);
  const profileId = repos.learner.getProfile()?.id;
  if (!profileId) return { ok: false, error: "请先完成 onboarding。" };
  if (!expected) return { ok: false, error: "请刷新今日计划后再调整。" };
  const result = setAvailableMinutes(repos, profileId, minutes, todayISO(), expected);
  if (!result.ok) return { ok: false, error: result.error };
  revalidateAll();
  return { ok: true, data: { plannedMinutes: result.plan.plannedForMinutes } };
}

/** 手动重新生成今日计划。 */
export async function regeneratePlanAction(expectedDate: string, sourceSession?: string): Promise<ActionResult<undefined>> {
  const repos = await getWriteRepositories(sourceSession);
  const profileId = repos.learner.getProfile()?.id;
  if (!profileId) return { ok: false, error: "请先完成 onboarding。" };
  if (expectedDate !== todayISO()) return { ok: false, error: "日期已变化，请刷新后查看今天的计划。" };
  ensurePlan(repos, profileId, expectedDate, { force: true });
  revalidateAll();
  return { ok: true, data: undefined };
}

export async function submitTaskAction(input: {
  taskId: string;
  answers: TaskAnswerInput[];
  writing: string;
  reviewedItemIds: string[];
  elapsedMinutes?: number;
}, sourceSession?: string): Promise<ActionResult<SubmissionFeedback>> {
  const repos = await getWriteRepositories(sourceSession);
  const profileId = repos.learner.getProfile()?.id;
  if (!profileId) return { ok: false, error: "请先完成 onboarding。" };

  try {
    const result = await submitTask(repos, profileId, input);
    if (!result.ok) return { ok: false, error: result.error };
    revalidateAll();
    return { ok: true, data: result.feedback };
  } catch (error) {
    return { ok: false, error: `提交失败：${(error as Error).message}` };
  }
}

export async function updateGoalAction(input: {
  examName: string;
  examDate: string;
  targetScore: number;
  examCountdownPaused?: boolean;
}, sourceSession?: string): Promise<ActionResult<undefined>> {
  const repos = await getWriteRepositories(sourceSession);
  const profileId = repos.learner.getProfile()?.id;
  if (!profileId) return { ok: false, error: "请先完成 onboarding。" };
  const parsed = settingsGoalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) };
  const today = todayISO();
  if (parsed.data.examCountdownPaused === false && parsed.data.examDate < today) {
    return { ok: false, error: "请选择今天或未来的考试日期，日期未定时可选择长期备考。" };
  }

  try {
    const result = repos.transaction(() => {
      const updated = updateGoal(repos, profileId, parsed.data);
      if (updated.ok) ensurePlan(repos, profileId, today, { force: true });
      return updated;
    });
    if (!result.ok) return { ok: false, error: result.error };
    revalidateAll();
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: `保存失败：${(error as Error).message}` };
  }
}

export async function updatePreferencesAction(input: StudyPreferences, sourceSession?: string): Promise<ActionResult<undefined>> {
  const repos = await getWriteRepositories(sourceSession);
  const profileId = repos.learner.getProfile()?.id;
  if (!profileId) return { ok: false, error: "请先完成 onboarding。" };
  const parsed = settingsPreferencesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) };

  try {
    repos.transaction(() => {
      updatePreferences(repos, profileId, parsed.data);
      ensurePlan(repos, profileId, todayISO(), { force: true });
    });
    revalidateAll();
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: `保存失败：${(error as Error).message}` };
  }
}

/** 把今天剩余任务标记为顺延，明天计划会重新考虑它们。 */
export async function deferRemainingAction(sourceSession?: string): Promise<ActionResult<{ moved: number }>> {
  const repos = await getWriteRepositories(sourceSession);
  const profileId = repos.learner.getProfile()?.id;
  if (!profileId) return { ok: false, error: "请先完成 onboarding。" };
  const { deferRemainingTasks } = await import("@/services/plan");
  const result = deferRemainingTasks(repos, profileId, todayISO());
  revalidateAll();
  return { ok: true, data: { moved: result.moved } };
}
