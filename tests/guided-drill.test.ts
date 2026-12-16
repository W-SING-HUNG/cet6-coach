import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { getPaperGuidance, paperSeenInDrills } from "@/services/paper-practice";
import { PAPER_CAUSES, type PaperPractice } from "@/domain/paper-practice";
import { getTaskDetail, submitTask } from "@/services/practice";
import { drillReminders, getActiveGuidedDrill, submitGuidedDrill } from "@/services/guided-drill";

const today = "2027-01-18";
const input = {
  elapsedMinutes: 36,
  reflection: "把转折前的例子当成了结论。",
  nextStep: "明天重听时记下转折词后的第一句。",
};

function setup(db: ReturnType<typeof createTestDb>, contentId = "listening", intensive = true, date = today) {
  const repos = createSqliteRepositories(db);
  const profile = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, examCountdownPaused: true });
  if (!profile.ok) throw new Error(profile.error);
  const profileId = profile.profile.id;
  repos.studyCycles.create(profileId, {
    startOn: today, endOn: "2027-02-21", intensiveMinutes: intensive ? 180 : null,
  });
  const plan = repos.plan.savePlan(profileId, {
    date, plannedForMinutes: 45, availableMinutes: 180,
    generatedBy: "deterministic_planner", notes: [], warnings: [],
    tasks: [{
      kind: "guided_drill", skill: "listening", title: "自备真题练听力",
      contentRef: { contentType: "guided_drill", contentId },
      estimatedMinutes: 45, order: 0, priority: "core", rationale: "先独立作答。", status: "pending",
    }],
  });
  const taskId = plan.tasks[0].id;
  return { repos, profileId, taskId, report: { ...input, taskId } };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2027, 0, 18, 14));
});
afterEach(() => vi.useRealTimers());

describe("按当日安排独立训练自备材料", () => {
  it("未完成的错因会顺延，只显示本人的笔记，不反复推送回忆任务自身", () => {
    for (const id of ["writing", "recall"]) {
      using db = createTestDb();
      const { repos, profileId, report } = setup(db, id);
      expect(submitGuidedDrill(repos, profileId, report)).toEqual({ ok: true });
      for (const day of ["2027-01-19", "2027-01-21", "2027-01-25"]) {
        const notes = drillReminders(repos, profileId, day);
        if (id === "recall") expect(notes).toEqual([]);
        else expect(notes[0].note).toContain(input.nextStep);
        expect(drillReminders(repos, "other", day)).toEqual([]);
      }
      expect(drillReminders(repos, profileId, "2027-01-20")).toMatchObject(
        id === "recall" ? [] : [{ id: report.taskId, round: 1, overdue: true }],
      );
    }
  });

  it("自备训练不读取应用题库，实际时长与复盘可回看，重复提交不记两次", async () => {
    using db = createTestDb();
    const { repos, profileId, taskId, report } = setup(db);
    expect(getTaskDetail(repos, taskId)).toMatchObject({ content: null, unavailableReason: null });
    expect(getActiveGuidedDrill(repos, profileId, taskId, today)?.kind).toBe("listening");
    expect((await submitTask(repos, profileId, { taskId })).ok).toBe(false);
    expect(repos.plan.getTask(taskId)?.status).toBe("pending");
    expect(submitGuidedDrill(repos, profileId, report)).toEqual({ ok: true });
    expect(submitGuidedDrill(repos, profileId, report).ok).toBe(false);
    expect(getActiveGuidedDrill(repos, profileId, taskId, today)).toBeNull();
    expect(repos.plan.getTask(taskId)?.status).toBe("completed");
    expect(repos.records.listRecentSessions(profileId, 10)).toHaveLength(1);
    const session = createSqliteRepositories(db).records.getSessionForTask(profileId, taskId);
    expect(session).toMatchObject({
      taskId, kind: "guided_drill", skill: "listening", durationMinutes: 36,
      totalCount: 0, correctCount: 0, score: 0,
    });
    expect(session?.feedbackSummary).toContain(input.reflection);
    expect(session?.feedbackSummary).toContain(input.nextStep);
    expect(repos.records.getSessionForTask("other", taskId)).toBeNull();
    expect(repos.records.getSkillEvidence(profileId)).toEqual({});
    expect(repos.records.getActivity(profileId, 1, today)[0]).toMatchObject({ tasksCompleted: 1, minutes: 36 });
  });

  it("模考必须走整卷登记流程，不能靠一般复盘完成", () => {
    using db = createTestDb();
    const { repos, profileId, taskId, report } = setup(db, "mock");
    expect(getActiveGuidedDrill(repos, profileId, taskId, today)?.kind).toBe("mock");
    expect(submitGuidedDrill(repos, profileId, report).ok).toBe(false);
    expect(repos.plan.getTask(taskId)?.status).toBe("pending");
    expect(repos.records.getSessionForTask(profileId, taskId)).toBeNull();
  });

  it("不接收空白、过长、重复的收获和下一步，不接收无效时间", () => {
    using db = createTestDb();
    const { repos, profileId, taskId, report } = setup(db);
    for (const patch of [
      { reflection: "   " }, { nextStep: "……" }, { nextStep: input.reflection }, { reflection: "错".repeat(161) },
      { elapsedMinutes: 0 }, { elapsedMinutes: 601 }, { elapsedMinutes: 12.5 }, { elapsedMinutes: "35" },
    ]) expect(submitGuidedDrill(repos, profileId, { ...report, ...patch }).ok).toBe(false);
    expect(repos.plan.getTask(taskId)?.status).toBe("pending");
    expect(repos.records.getSessionForTask(profileId, taskId)).toBeNull();
  });

  it("跨人、跨日、取消计划和撤销任务都会拒绝旧页面提交", () => {
    using db = createTestDb();
    const { repos, profileId, taskId, report } = setup(db);
    expect(submitGuidedDrill(repos, "other", report).ok).toBe(false);
    vi.setSystemTime(new Date(2027, 0, 19, 10));
    expect(submitGuidedDrill(repos, profileId, report).ok).toBe(false);
    vi.setSystemTime(new Date(2027, 0, 18, 16));
    repos.plan.updateTaskStatus(taskId, "skipped", null);
    expect(submitGuidedDrill(repos, profileId, report).ok).toBe(false);
    repos.plan.updateTaskStatus(taskId, "pending", null);
    repos.studyCycles.shorten(profileId, "2027-01-17");
    expect(submitGuidedDrill(repos, profileId, report).ok).toBe(false);
    expect(repos.records.getSessionForTask(profileId, taskId)).toBeNull();
  });

  it("普通计划、未知训练类型和春节初一无法执行强化训练", () => {
    for (const [kind, intensive, date] of [
      ["writing", false, today], ["other", true, today], ["reading", true, "2027-02-06"],
    ] as const) {
      using db = createTestDb();
      vi.setSystemTime(new Date(`${date}T14:00:00`));
      const { repos, profileId, taskId, report } = setup(db, kind, intensive, date);
      expect(getActiveGuidedDrill(repos, profileId, taskId, date)).toBeNull();
      expect(submitGuidedDrill(repos, profileId, report).ok).toBe(false);
    }
  });

  it("保存练习记录失败时任务状态一并回滚", () => {
    using db = createTestDb();
    const { repos, profileId, taskId, report } = setup(db);
    repos.plan.updateTaskStatus(taskId, "in_progress", null);
    vi.spyOn(repos.records, "saveSession").mockImplementationOnce(() => { throw new Error("写入失败"); });
    expect(() => submitGuidedDrill(repos, profileId, report)).toThrow("写入失败");
    expect(repos.plan.getTask(taskId)?.status).toBe("in_progress");
    expect(repos.records.getSessionForTask(profileId, taskId)).toBeNull();
    expect(submitGuidedDrill(repos, profileId, report).ok).toBe(true);
  });
});

describe("纸质分项记录和选练依据", () => {
  const entry: PaperPractice = {
    skill: "listening", paper: "2023 年 6 月第 1 套", question: "第 8 题",
    result: "wrong", cause: "pivot", answer: "B", expected: "C · but 后改了主意",
  };

  it("一次保存卷题与笔记，重开后仍能复查首答，分项和换题均不可重复当新卷", () => {
    using db = createTestDb();
    const { repos, profileId, taskId, report } = setup(db);
    const payload = { ...report, paperPractice: { ...entry, paper: " \u200b" + entry.paper, question: entry.question + "  " } };
    vi.spyOn(repos.records, "saveSession").mockImplementationOnce(() => { throw new Error("写入失败"); });
    expect(() => submitGuidedDrill(repos, profileId, payload)).toThrow("写入失败");
    expect(repos.plan.getTask(taskId)?.contentRef?.paperPractice).toBeUndefined();
    expect(submitGuidedDrill(repos, profileId, payload)).toEqual({ ok: true });
    const restored = createSqliteRepositories(db);
    expect(restored.plan.getTask(taskId)?.contentRef).toMatchObject({ contentId: "listening", paperPractice: entry });
    expect(restored.records.getSkillEvidence(profileId)).toEqual({});
    expect(restored.records.getSessionForTask(profileId, taskId)).toMatchObject({ correctCount: 0, totalCount: 0, score: 0 });
    const next = "2027-01-19";
    const [hint] = drillReminders(restored, profileId, next);
    expect(hint.title).toContain("2023 年 6 月第 1 套 · 听力 · 第 8 题");
    expect(hint.title).not.toContain("转折");
    expect(hint.note).toContain("首答有误 · 错过转折\n首答 · B\n核对依据 · C · but 后改了主意");
    expect(getPaperGuidance(restored, profileId, today, "listening")).toMatchObject({
      taskId, date: today, lessonId: "listening-pivot", action: PAPER_CAUSES.pivot.action,
    });
    expect(getPaperGuidance(restored, profileId, today, "reading")).toBeNull();
    expect(getPaperGuidance(restored, profileId, "2027-02-01")).toBeNull();
    expect(paperSeenInDrills(restored, profileId, "２０２３年6月第1套", today)).toBe(true);
    expect(paperSeenInDrills(restored, "other", entry.paper, next)).toBe(false);
    expect(paperSeenInDrills(restored, profileId, entry.paper, "2027-01-17")).toBe(false);
    restored.records.saveNoteCheck(profileId, { taskId, date: next, outcome: "transfer", evidence: "新卷 A\n第 6 题\n原文最后一句" });
    expect(paperSeenInDrills(restored, profileId, "新卷a", today)).toBe(false);
    expect(paperSeenInDrills(restored, profileId, "新卷a", next)).toBe(true);
    expect(paperSeenInDrills(restored, profileId, "新卷B", next)).toBe(false);
  });

  it("拒绝伪造的卷题、错因或跨科提交，未核对时另给核对提示", () => {
    using db = createTestDb();
    const { repos, profileId, report, taskId } = setup(db);
    for (const patch of [
      { paper: "  " }, { question: "？" }, { paper: "卷".repeat(81) }, { question: "1".repeat(41) },
      { expected: "A".repeat(121) }, { result: "correct" }, { result: "pending" }, { result: "other" },
      { cause: "constructor" }, { cause: "thesis" }, { skill: "reading", cause: "scope" }, { score: 600 },
    ]) {
      expect(submitGuidedDrill(repos, profileId, { ...report, paperPractice: { ...entry, ...patch } }).ok).toBe(false);
    }
    expect(repos.plan.getTask(taskId)?.status).toBe("pending");
    expect(submitGuidedDrill(repos, profileId, { ...report, paperPractice: {
      paper: entry.paper, skill: entry.skill, question: entry.question, result: "pending",
    } }).ok).toBe(true);
    expect(getPaperGuidance(repos, profileId, today)?.action).toContain("先用配套答案核对");
  });

  it("不让复习和订正冒充新题，首答正确时也不据此推断薄弱", () => {
    for (const kind of ["recall", "correction", "listening"]) {
      using db = createTestDb();
      const { repos, profileId, report } = setup(db, kind);
      const result = submitGuidedDrill(repos, profileId, { ...report, paperPractice: {
        ...entry, result: "correct", cause: undefined,
      } });
      expect(result.ok).toBe(kind === "listening");
      expect(getPaperGuidance(repos, profileId, today)).toBeNull();
    }
  });

  it("跨卷反复失误优先，仅按规范化后的不同卷名计数，不把猜测和已完成笔记算入", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    const row = (taskId: string, date: string, patch: Partial<PaperPractice> = {}) => ({
      taskId, date, title: "听力", note: "", contentId: "listening", paperPractice: { ...entry, ...patch },
    });
    vi.spyOn(repos.records, "listGuidedNotes").mockReturnValue([
      row("0", "2027-01-07", { paper: "旧卷" }),
      row("1", "2027-01-11"), row("2", "2027-01-12", { paper: "２０２３年6月第1套" }),
      row("3", "2027-01-13", { paper: "B 卷" }),
      row("4", "2027-01-15", { paper: "C 卷", result: "unsure" }),
      row("5", "2027-01-16", { paper: "D 卷", cause: "detail" }),
    ]);
    vi.spyOn(repos.records, "listNoteChecks").mockReturnValue(["08", "10", "14"].map(day => ({
      date: "2027-01-" + day, taskId: "0", outcome: "recalled", evidence: "",
    })));
    expect(getPaperGuidance(repos, profileId, today)).toMatchObject({
      taskId: "3", evidence: expect.stringContaining("2 份不同卷名"), lessonId: "listening-pivot",
    });
  });
});
