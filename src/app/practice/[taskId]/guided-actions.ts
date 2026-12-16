"use server";

import { revalidatePath } from "next/cache";
import { getRepositories } from "@/repositories/sqlite";
import { submitGuidedDrill, type GuidedDrillReport } from "@/services/guided-drill";

export async function saveGuidedDrillAction(input: GuidedDrillReport) {
  try {
    const repos = getRepositories();
    const profile = repos.learner.getProfile();
    if (!profile) return { ok: false as const, error: "请先完成初始设置。" };
    const result = submitGuidedDrill(repos, profile.id, input);
    if (result.ok) {
      for (const route of ["/today", "/practice", "/review", "/progress", "/plan", `/practice/${input.taskId}`]) {
        revalidatePath(route);
      }
    }
    return result;
  } catch {
    return { ok: false as const, error: "暂时无法确认已保存，请刷新后检查这项练习。" };
  }
}
