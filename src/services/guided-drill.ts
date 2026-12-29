import { z } from "zod";
import { cleanMockPaper } from "@/domain/full-mock";
import { PAPER_CAUSES, PAPER_RESULTS, type PaperCause, type PaperPractice } from "@/domain/paper-practice";
import { SKILLS } from "@/domain/types";
import { validBookmark } from "@/domain/course-guide";
import { drillSkill, recordedDrillMinutes } from "@/domain/drill-work";
import { studyAvailability } from "@/domain/study-availability";
import { nowISO, todayISO } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";
import { drillReminders, MAX_RECALL_NOTES, newNoteLimit } from "./drill-reminders";
import { fitAfterOverrun } from "./plan";

export { drillReminders };

const drillKinds = z.enum(["listening", "reading", "writing", "translation", "recall", "correction", "mock"]);
export type GuidedDrillKind = z.infer<typeof drillKinds>;

const note = z.string().trim().min(2).max(160).regex(/[\p{L}\p{N}]/u);
const locator = (length: number) => z.string().trim().max(length).transform(cleanMockPaper)
  .pipe(z.string().min(1).regex(/[\p{L}\p{N}]/u));
const answer = z.string().trim().min(1).max(120);
const paperEntry = z.strictObject({
  paper: locator(80),
  question: locator(40),
  skill: z.enum(SKILLS),
  result: z.custom<PaperPractice["result"]>(value => typeof value === "string" && Object.hasOwn(PAPER_RESULTS, value)),
  cause: z.custom<PaperCause>(value => typeof value === "string" && Object.hasOwn(PAPER_CAUSES, value)).optional(),
  answer: answer.optional(),
  expected: answer.optional(),
}).refine(({ skill, cause, result }) =>
  !cause || ((result === "wrong" || result === "unsure") && PAPER_CAUSES[cause]?.skill === skill));

const block = z.object({
  taskId: z.string().min(1).max(128),
  elapsedMinutes: z.number().int().min(1).max(600),
  audio: z.strictObject({
    set: z.number().int().min(1).max(5), seconds: z.number().int().min(0).max(7200), ended: z.boolean(),
  }).optional(),
  bookmark: z.strictObject({
    video: z.string().max(16), seconds: z.number().int().positive(), watched: z.boolean(),
  }).optional(),
});
const report = z.union([block.extend({
  resume: z.strictObject({
    stage: z.enum(["practice", "review"]),
    position: z.string().trim().min(1).max(80).regex(/[\p{L}\p{N}]/u),
    reflection: z.string().trim().max(160).optional(),
    nextStep: z.string().trim().max(160).optional(),
  }),
  paperPractice: paperEntry.optional(),
}).strict(), block.extend({
  resume: z.undefined().optional(),
  recalledTaskIds: z.array(z.string().min(1).max(128)).max(MAX_RECALL_NOTES).optional(),
  missedTaskIds: z.array(z.string().min(1).max(128)).max(MAX_RECALL_NOTES).optional(),
  paperPractice: paperEntry.optional(),
  reviewIntent: z.enum(["auto", "pin", "journal"]).optional(),
  reflection: note,
  nextStep: note,
}).refine(({ reflection, nextStep }) => reflection !== nextStep)]);

export type GuidedDrillReport = z.input<typeof report>;

/** 页面读取和提交都按本人当天的实际安排检查，旧标签页不能使已撤销的任务重新生效。 */
export function getActiveGuidedDrill(repos: Repositories, profileId: string, taskId: string, today: string) {
  const profile = repos.learner.getProfile();
  if (!profile || profile.id !== profileId ||
      studyAvailability(today, profile.preferences).restReason === "lunar-new-year") return null;
  const cycle = repos.studyCycles.getLatest(profileId);
  if (!cycle?.intensiveMinutes || today < cycle.startOn || today > cycle.endOn) return null;
  const plan = repos.plan.getPlan(profileId, today);
  if (!plan || plan.availableMinutes <= 0) return null;
  const task = plan.tasks.find((item) => item.id === taskId);
  if (task?.kind !== "guided_drill" || task.contentRef?.contentType !== "guided_drill" ||
      (task.status !== "pending" && task.status !== "in_progress")) return null;
  const kind = drillKinds.safeParse(task.contentRef.contentId);
  return kind.success ? { task, kind: kind.data, cycle } : null;
}

export function submitGuidedDrill(
  repos: Repositories,
  profileId: string,
  raw: unknown,
): { ok: true } | { ok: false; error: string } {
  const parsed = report.safeParse(raw);
  if (!parsed.success) {
    if (raw && typeof raw === "object" && "resume" in raw && raw.resume) {
      return { ok: false, error: "请核对实际用时和续练位置，位置限 80 字。" };
    }
    if (raw && typeof raw === "object" && "paperPractice" in raw) {
      return { ok: false, error: "请核对卷名、题号和首答结果。错因只能选本科目对应的问题，首答与依据各限 120 字。" };
    }
    return { ok: false, error: "请填写 1 到 600 的整数分钟数，并分别写下练习收获和下次做法，每项 2 到 160 字。" };
  }
  const data = parsed.data;
  const { taskId, elapsedMinutes, paperPractice, resume, bookmark, audio } = data;
  const recalledTaskIds = (!data.resume && data.recalledTaskIds) || [];
  const missedTaskIds = (!data.resume && data.missedTaskIds) || [];
  return repos.transaction(() => {
    const today = todayISO();
    const active = getActiveGuidedDrill(repos, profileId, taskId, today);
    if (!active || active.kind === "mock") {
      return { ok: false, error: "这项练习已完成、已调整或需要单独登记模考。请回今日计划查看。" };
    }
    if (resume && (!drillSkill(active.kind) || active.task.skill !== active.kind)) {
      return { ok: false, error: "只有分项训练可以保存续练位置。" };
    }
    if (bookmark && !validBookmark(active.kind, bookmark)) {
      return { ok: false, error: "视频和科目不匹配，或停留时间超出本讲时长。" };
    }
    if (audio && (active.kind !== "listening" || active.task.skill !== "listening")) {
      return { ok: false, error: "只有听力分项可以保存录音进度。" };
    }
    if (paperPractice && (paperPractice.skill !== active.kind || paperPractice.skill !== active.task.skill)) {
      return { ok: false, error: "请在对应科目的分项训练中记录这道纸质真题。" };
    }
    const checkedIds = [...recalledTaskIds, ...missedTaskIds];
    if (checkedIds.length) {
      const due = new Set(drillReminders(repos, profileId, today, active.cycle).map((item) => item.id));
      if (active.kind !== "recall" || new Set(checkedIds).size !== checkedIds.length ||
          checkedIds.some((id) => !due.has(id))) {
        return { ok: false, error: "核对的笔记有重复或不在本次练习内，请刷新后重试。" };
      }
    }
    const checked = {
      title: resume ? active.task.title.split(" · ")[0] + (resume.stage === "review" ? " · 待复盘" : " · 待续练") : active.task.title,
      estimatedMinutes: active.task.estimatedMinutes,
      contentRef: {
        contentType: "guided_drill" as const,
        contentId: active.kind,
        ...(active.task.contentRef?.continuation ? { continuation: active.task.contentRef.continuation } : {}),
        ...(bookmark ? { bookmark } : {}),
        ...(audio ? { audio } : {}),
        ...(resume ? { resume: {
          ...resume, recordedMinutes: recordedDrillMinutes(active.task.contentRef?.continuation, elapsedMinutes),
        } } : {}),
        ...(active.kind === "recall" ? { recalledTaskIds } : {
          ...(paperPractice ? { paperPractice } : {}),
          ...(!data.resume && { notePlan: {
            intent: data.reviewIntent ?? ("auto" as const),
            limit: newNoteLimit(repos, profileId, today),
          } }),
        }),
      },
    };
    const submittedAt = nowISO();
    if (!repos.plan.completeTask(taskId, submittedAt, checked)) {
      return { ok: false, error: "这项练习已经保存，请回今日计划查看。" };
    }
    for (const id of missedTaskIds) {
      repos.records.saveNoteCheck(profileId, { taskId: id, date: today, outcome: "missed", evidence: "" });
    }
    // 学习者自行记录的练习量。实际起止时刻未知，保存提交时间，不推断答题表现。
    repos.records.saveSession({
      profileId,
      taskId,
      kind: "guided_drill",
      skill: active.task.skill,
      startedAt: submittedAt,
      finishedAt: submittedAt,
      durationMinutes: elapsedMinutes,
      correctCount: 0,
      totalCount: 0,
      score: 0,
      feedbackSummary: data.resume
        ? [`${data.resume.stage === "review" ? "待复盘" : "下次继续"} · ${data.resume.position}`,
          data.resume.reflection, data.resume.nextStep].filter(Boolean).join("\n")
        : `${data.reflection}\n下次练习 · ${data.nextStep}`,
    });
    // 实际超时立即缩减余下任务。提前做完不自动追加练习。
    if (elapsedMinutes > active.task.estimatedMinutes) {
      fitAfterOverrun(repos, profileId, active.task.planId);
    }
    return { ok: true };
  });
}
