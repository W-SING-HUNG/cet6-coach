"use server";

import { revalidatePath } from "next/cache";
import { getRepositories } from "@/repositories/sqlite";
import { getActiveGuidedDrill, submitGuidedDrill, type GuidedDrillReport } from "@/services/guided-drill";
import { todayISO } from "@/lib/date";
import { resumeDrill, type ResumeOffer } from "@/services/resume-drill";

export async function startDrillClockAction(taskId: string) {
  if (typeof taskId !== "string") return false;
  const repos = getRepositories();
  const started = repos.transaction(() => {
    const profile = repos.learner.getProfile();
    const active = profile && getActiveGuidedDrill(repos, profile.id, taskId, todayISO());
    if (!active) return false;
    if (active.task.status === "pending") repos.plan.updateTaskStatus(taskId, "in_progress", null);
    return true;
  });
  if (started) revalidatePath("/today");
  return started;
}

export async function resumeDrillAction(taskId: string, offer: ResumeOffer) {
  try {
    const repos = getRepositories();
    const profile = repos.learner.getProfile();
    if (!profile || typeof taskId !== "string") return { ok: false as const, error: "请回到今日查看当前任务。" };
    const result = resumeDrill(repos, profile.id, taskId, offer);
    if (result.ok) {
      for (const path of ["/today", "/practice", "/plan", `/practice/${taskId}`]) revalidatePath(path);
    }
    return result;
  } catch {
    return { ok: false as const, error: "请回到今日确认续练安排。" };
  }
}

export async function saveGuidedDrillAction(input: GuidedDrillReport) {
  try {
    const repos = getRepositories();
    const profile = repos.learner.getProfile();
    if (!profile) return { ok: false as const, error: "请先完成初始设置。" };
    const result = submitGuidedDrill(repos, profile.id, input);
    if (result.ok) {
      for (const route of ["/today", "/practice", "/practice/courses", "/review", "/progress", "/plan", `/practice/${input.taskId}`]) {
        revalidatePath(route);
      }
    }
    return result;
  } catch {
    return { ok: false as const, error: "暂时无法确认已保存，请刷新后检查这项练习。" };
  }
}
