import { continuationTask, drillSkill } from "@/domain/drill-work";
import { studyAvailability } from "@/domain/study-availability";
import { todayISO } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";
import { completedPlanMinutes } from "./plan";

export type ResumeOffer = {
  minutes: number;
  revision: number;
  adjusted?: { id: string; title: string; minutes: number };
};

/** 暂存的时间已记过。同日仅恢复最新的停点，先用空余时间，再考虑压缩一个尚未开始的分项。 */
function resumeOptions(repos: Repositories, profileId: string, taskId: string) {
  const today = todayISO();
  const profile = repos.learner.getProfile();
  const cycle = repos.studyCycles.getLatest(profileId);
  if (profile?.id !== profileId || !cycle?.intensiveMinutes || today < cycle.startOn || today > cycle.endOn ||
      studyAvailability(today, profile.preferences).restReason === "lunar-new-year") return null;
  const plan = repos.plan.getPlan(profileId, today);
  const source = plan?.tasks.find(t => t.id === taskId);
  const ref = source?.contentRef;
  if (!plan || !source || source.kind !== "guided_drill" || source.status !== "completed" ||
      ref?.contentType !== "guided_drill" || !ref.resume || ref.contentId !== source.skill) return null;
  const skill = source.skill;
  const latest = plan.tasks.findLast(t => t.kind === "guided_drill" && t.contentRef?.contentId === skill && t.status !== "skipped");
  if (latest?.id !== source.id || !plan.availableMinutes) return null;
  const open = plan.tasks.filter(t => t.status === "pending" || t.status === "in_progress");
  if (open.some(t => t.contentRef?.contentId === "mock")) return null;
  const remaining = plan.availableMinutes - completedPlanMinutes(repos, profileId, plan);
  const free = remaining - open.reduce((sum, task) => sum + task.estimatedMinutes, 0);
  if (remaining < 5 || free < 0) return null;

  const donor = free >= 5 ? undefined : open.findLast(t =>
    t.status === "pending" && t.kind === "guided_drill" && !t.contentRef?.continuation &&
    drillSkill(t.contentRef?.contentId) && t.estimatedMinutes >= 10);
  // 每项至少留五分钟。复习和整卷不动，也不增加今天的总时间。
  const room = free + (donor ? donor.estimatedMinutes - 5 : 0);
  if (room < 5) return null;
  const spent = repos.records.getSessionForTask(profileId, taskId)?.durationMinutes ?? 0;
  const desired = ref.resume.stage === "review" ? 15 : Math.min(30, Math.max(10, source.estimatedMinutes - spent));
  const minutes = Math.min(room, desired);
  const offer: ResumeOffer = {
    minutes, revision: plan.revisionCount,
    ...(donor && { adjusted: { id: donor.id, title: donor.title, minutes: donor.estimatedMinutes + free - minutes } }),
  };
  const task = continuationTask(skill, { ...ref.resume, paper: ref.paperPractice }, minutes);
  return { offer, plan, task, used: plan.availableMinutes - remaining };
}

export function getResumeOffer(repos: Repositories, profileId: string, taskId: string) {
  return resumeOptions(repos, profileId, taskId)?.offer ?? null;
}

export function resumeDrill(repos: Repositories, profileId: string, taskId: string, expected: ResumeOffer) {
  return repos.transaction(() => {
    const options = resumeOptions(repos, profileId, taskId);
    if (!options || !expected || expected.revision !== options.offer.revision ||
        expected.minutes !== options.offer.minutes || expected.adjusted?.id !== options.offer.adjusted?.id ||
        expected.adjusted?.minutes !== options.offer.adjusted?.minutes) {
      return { ok: false as const, error: "今日安排已变化，请返回今日查看最新任务。" };
    }
    const { plan, task, used, offer: { adjusted } } = options;
    const rest = plan.tasks.map(item => item.id !== adjusted?.id ? item : {
      ...item, id: undefined, estimatedMinutes: adjusted.minutes,
      rationale: "今天这项缩短了。先独立做一小段，再核对最不确定的一处。",
    });
    const tasks = [...rest, { ...task, order: rest.length, status: "pending" as const }];
    const plannedForMinutes = used + tasks.reduce((sum, t) =>
      sum + (t.status === "pending" || t.status === "in_progress" ? t.estimatedMinutes : 0), 0);
    const updated = repos.plan.savePlan(profileId, { ...plan, plannedForMinutes, tasks });
    const active = updated.tasks.at(-1);
    if (!active?.contentRef?.continuation || active.status !== "pending") throw Error("续练未保存");
    repos.plan.updateTaskStatus(active.id, "in_progress", null);
    return { ok: true as const, taskId: active.id };
  });
}
