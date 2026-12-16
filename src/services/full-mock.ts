import { z } from "zod";
import { cleanMockPaper, mockPaperIdentity } from "@/domain/full-mock";
import type { FullMockResult } from "@/domain/models";
import { isISODate, nowISO } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";
import { ensurePlan, ensureTodayMockTask } from "./plan";
import { paperSeenInDrills } from "./paper-practice";

export const mockInput = z.object({
  cycleId: z.string().min(1),
  date: z.string().refine(isISODate),
  paper: z.string().trim().min(1).max(80).refine((paper) => mockPaperIdentity(paper).length > 0),
  elapsedMinutes: z.number().int().min(1).max(360),
  listening: z.number().int().min(0).max(25),
  reading: z.number().int().min(0).max(30),
  fresh: z.boolean(),
  strict: z.boolean(),
  writingPassed: z.boolean(),
  translationPassed: z.boolean(),
  reviewFailed: z.literal(true).optional(),
}).refine((row) => !row.reviewFailed || !row.writingPassed || !row.translationPassed);

type MockSave = { ok: true } | { ok: false; error: string };
const staleTask = "这项整卷任务已改变，请返回今日计划查看。";
const staleRecord = "这天的成绩已经变化。请刷新页面，核对最新记录后再订正。";

function sameMock(a: FullMockResult, b: FullMockResult) {
  return mockInput.keyof().options.every((key) => a[key] === b[key]);
}

export function saveFullMock(
  repos: Repositories, profileId: string, today: string, input: unknown, taskId?: string,
  expected?: FullMockResult,
): MockSave {
  const parsed = mockInput.safeParse(input);
  if (!parsed.success || !isISODate(today)) {
    return { ok: false, error: "请检查日期、卷名和用时。听力填 0 到 25，阅读填 0 到 30，均为整数。" };
  }
  const result = parsed.data;
  if (taskId !== undefined && (typeof taskId !== "string" || !taskId || result.date !== today)) {
    return { ok: false, error: staleTask };
  }

  try {
    return repos.transaction<MockSave>(() => {
      const cycle = repos.studyCycles.getLatest(profileId);
      if (repos.learner.getProfile()?.id !== profileId || !cycle?.intensiveMinutes || cycle.id !== result.cycleId) {
        return { ok: false, error: "强化计划已改变，请刷新后查看当前计划。" };
      }
      if (result.date < cycle.startOn || result.date > cycle.endOn || result.date > today) {
        return { ok: false, error: "只可记录本轮开始后已经完成的整卷，请核对作答日期。" };
      }

      const all = repos.studyCycles.listMocks(profileId);
      const previous = all.find((item) => item.date === result.date);
      const key = mockPaperIdentity(result.paper);
      if (previous && (previous.cycleId !== cycle.id || mockPaperIdentity(previous.paper) !== key)) {
        return { ok: false, error: "这天已经登记过另一份试卷。每天只记一份，请检查作答日期。" };
      }
      if (!previous && (all.some((item) => mockPaperIdentity(item.paper) === key) ||
        repos.studyCycles.listMaintenanceLogs(profileId).some((log) => log.mock && mockPaperIdentity(log.mock.paper) === key))) {
        return { ok: false, error: "这份卷已在其他日期记录过。订正成绩请选原日期，复测请换另一份新卷。" };
      }
      if (result.fresh && !previous?.fresh && paperSeenInDrills(repos, profileId, result.paper, result.date)) {
        return { ok: false, error: "这份卷已用于纸质练习或换题验证。请取消新卷标记，或换一份没做过的卷。" };
      }
      result.paper = previous?.paper ?? cleanMockPaper(result.paper);

      // 补录过去的自测只记入整卷对照，不能替今天的任务打卡或补造历史训练时长。
      let task = result.date === today
        ? repos.plan.getPlan(profileId, today)?.tasks.find((item) =>
          item.kind === "guided_drill" && item.contentRef?.contentType === "guided_drill" &&
          item.contentRef.contentId === "mock" && item.status !== "skipped")
        : undefined;
      if (taskId !== undefined && task?.id !== taskId) return { ok: false, error: staleTask };

      // 先比对提交结果，网络重试可以安全返回。真正修改时，必须仍是打开表单时看到的那份成绩。
      if (previous && sameMock(result, previous)) return { ok: true };
      if (previous ? !expected || !sameMock(expected, previous) : expected !== undefined) {
        return { ok: false, error: staleRecord };
      }
      if (!task && !previous && result.date === today) task = ensureTodayMockTask(repos, profileId, today);
      if (task && task.status !== "completed") {
        const submittedAt = nowISO();
        if (!repos.plan.completeTask(task.id, submittedAt)) throw new Error(staleTask);
        repos.records.saveSession({
          profileId, taskId: task.id, kind: "guided_drill", skill: "reading",
          startedAt: submittedAt, finishedAt: submittedAt, durationMinutes: result.elapsedMinutes,
          totalCount: 0, correctCount: 0, score: 0,
          feedbackSummary: "整卷模拟已记录。自报成绩可在阶段计划中查看。",
        });
      }
      repos.studyCycles.saveMock(profileId, result);
      if (today <= cycle.endOn) ensurePlan(repos, profileId, today, { force: true });
      return { ok: true };
    });
  } catch {
    return { ok: false, error: "整卷记录未能保存，请刷新后重试。" };
  }
}
