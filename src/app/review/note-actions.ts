"use server";

import { revalidatePath } from "next/cache";
import { getRepositories } from "@/repositories/sqlite";
import { promoteJournalNote, submitNoteCheck, type CheckInput } from "@/services/note-review";

export async function saveNoteCheckAction(input: CheckInput) {
  try {
    const repos = getRepositories();
    const profile = repos.learner.getProfile();
    if (!profile) return { ok: false as const, error: "请先完成学习设置。" };
    const result = submitNoteCheck(repos, profile.id, input);
    if (result.ok) {
      for (const route of ["/review", "/today", "/plan", "/progress", "/practice"]) {
        revalidatePath(route);
      }
    }
    return result;
  } catch {
    return { ok: false as const, error: "暂时无法确认已保存，请刷新后核对这条笔记。" };
  }
}

export async function addToReviewAction(taskId: string, date: string) {
  try {
    const repos = getRepositories();
    const profile = repos.learner.getProfile();
    if (!profile || !promoteJournalNote(repos, profile.id, taskId, date)) return false;
    for (const route of ["/review", "/today", "/plan", "/progress", "/practice"]) revalidatePath(route);
    return true;
  } catch {
    return false;
  }
}
