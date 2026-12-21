"use server";

import { revalidatePath } from "next/cache";
import { todayISO } from "@/lib/date";
import { getWriteRepositories } from "@/lib/study-request";
import { saveMaintenance } from "@/services/maintenance";

export async function saveMaintenanceAction(cycleId: string, renderedOn: string, input: unknown, sourceSession?: string) {
  const repos = await getWriteRepositories(sourceSession);
  try {
    const profile = repos.learner.getProfile();
    if (!profile) return { ok: false as const, error: "请先完成学习设置。" };
    const result = saveMaintenance(repos, profile.id, todayISO(), cycleId, renderedOn, input);
    if (result.ok) {
      for (const path of ["/today", "/plan", "/progress", "/review", "/practice"]) revalidatePath(path);
    }
    return result;
  } catch {
    return { ok: false as const, error: "暂时无法确认保存结果，请刷新后核对维持计划。" };
  }
}
