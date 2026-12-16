import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import { gradeResponse } from "@/domain/expert-training";
import { addDays } from "@/lib/date";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING, updateGoal } from "@/services/onboarding";
import { getTodayView, setAvailableMinutes, submitPlannedReadingRun } from "@/services/plan";
import type { TodayTaskView } from "@/services/plan";
import { getStudyCycleView, startStudyCycle } from "@/services/study-cycle";
import { getPaperDetail } from "@/services/papers";
import { runImport } from "@/services/paper-import";
import { startReadingRun } from "@/services/expert-training";
import { buildFixturePackage, writeFixturePackage } from "../scripts/paper-fixture";

const startOn = "2027-01-18";
const endOn = "2027-02-14";
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cet6-round-"));
  vi.stubEnv("CET6_CONTENT_ROOT", root);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  rmSync(root, { force: true, recursive: true });
});

function setup(db: ReturnType<typeof createTestDb>) {
  const repos = createSqliteRepositories(db);
  const result = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, examCountdownPaused: true });
  if (!result.ok) throw new Error(result.error);
  return { repos, profileId: result.profile.id };
}

function answerReading({ repos, profileId }: ReturnType<typeof setup>, task: TodayTaskView, missFirst = false) {
  const target = task.candidate!;
  const section = getPaperDetail(repos, target.paperId)!.content!.sections.find((part) => part.id === target.sectionId)!;
  const started = startReadingRun(repos, profileId, target.paperId, target.sectionId);
  if (!started.ok) throw new Error(started.error);
  const responses = section.groups.flatMap((group) => group.questions.map((q) => ({
    questionId: q.id, value: gradeResponse(q, null).correctAnswerValue,
  })));
  if (missFirst) responses[0].value = responses[0].value === "A" ? "B" : "A";
  expect(submitPlannedReadingRun(repos, profileId, {
    runId: started.run.id, responses, elapsedSeconds: 420, changedQuestionIds: [],
  }, task.task.id).ok).toBe(true);
  return target;
}

describe("固定阶段计划与今日训练", () => {
  it("只在主动开始后建一轮，重复点击、重访和漏学都不能推迟截止日", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    expect(getStudyCycleView(repos, profileId, startOn)).toBeNull();
    expect(startStudyCycle(repos, profileId, "2027-02-30", startOn).ok).toBe(false);
    expect(startStudyCycle(repos, profileId, "2026-12-20", startOn).ok).toBe(false);
    expect(startStudyCycle(repos, profileId, startOn, startOn).ok).toBe(true);
    const first = repos.studyCycles.getLatest(profileId)!;
    expect(first.endOn).toBe(endOn);
    expect(startStudyCycle(repos, profileId, "2027-02-01", "2027-01-20").ok).toBe(false);
    expect(getStudyCycleView(repos, profileId, startOn)?.calendar.totalAvailableMinutes).toBe(26 * 60);
    expect(setAvailableMinutes(repos, profileId, 0, startOn).ok).toBe(true);
    const missed = getStudyCycleView(repos, profileId, "2027-01-26")!;
    expect(missed.calendar.endOn).toBe(endOn);
    expect(missed.calendar.totalAvailableMinutes).toBe(25 * 60);
    expect(missed.milestones[0].status).toBe("missed");
    expect(missed.calendar.currentPhase?.kind).toBe("targeted");
    expect(getTodayView(repos, profileId, "2027-02-06").nextTask).toBeNull();
    const ended = getStudyCycleView(repos, profileId, "2027-02-15")!;
    expect(ended.calendar.state).toBe("ended");
    expect(ended.milestones.every((item) => item.status === "missed")).toBe(true);
    expect(getTodayView(repos, profileId, "2027-02-15").nextTask).toBeNull();
    expect(repos.studyCycles.getLatest(profileId)?.id).toBe(first.id);
    expect(startStudyCycle(repos, profileId, "2027-02-15", "2027-02-15").ok).toBe(true);
    expect(repos.studyCycles.getLatest(profileId)?.id).not.toBe(first.id);
    expect(getTodayView(repos, profileId, "2027-02-15").tasks.some(({ task }) => task.title.startsWith("补做"))).toBe(false);
  });

  it("考期提前会截到考前一天，之后更改设置也不会拉长已经定好的周期", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 17, 12));
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    const setExam = (date: string) => updateGoal(repos, profileId, {
      examName: "CET-6", examDate: date, targetScore: 500, examCountdownPaused: false,
    });
    setExam("2027-02-03");
    expect(startStudyCycle(repos, profileId, "2027-02-03", startOn).ok).toBe(false);
    expect(startStudyCycle(repos, profileId, startOn, startOn).ok).toBe(true);
    expect(repos.studyCycles.getLatest(profileId)?.endOn).toBe("2027-02-02");
    setExam("2027-01-23");
    setExam("2027-04-10");
    const view = getStudyCycleView(repos, profileId, startOn)!;
    expect(view.calendar.endOn).toBe("2027-01-22");
    expect(view.calendar.phases.map((phase) => phase.kind)).toEqual(["checkpoint"]);
    expect(getTodayView(repos, profileId, "2027-01-23").nextTask).toBeNull();
  });

  it("连续改期不重分已经学习的日期，也不把当天的专项记录变成复测", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 27, 12));
    expect(startStudyCycle(repos, profileId, startOn, startOn).ok).toBe(true);
    const today = "2027-01-27";
    const task = getTodayView(repos, profileId, today).nextTask!;
    expect(repos.plan.completeTask(task.task.id, new Date().toISOString())).toBe(true);
    for (const examDate of ["2027-02-01", "2027-01-30"]) {
      updateGoal(repos, profileId, { examName: "CET-6", examDate, targetScore: 500, examCountdownPaused: false });
      const current = getStudyCycleView(createSqliteRepositories(db), profileId, today)!;
      expect(current.calendar.phases[0]).toMatchObject({ kind: "baseline", endOn: "2027-01-24" });
      expect(current.calendar.currentPhase?.kind).toBe("targeted");
      expect(current.evidence.phases[1]).toMatchObject({ activeDays: 1, completedTasks: 1 });
      expect(current.calendar.phases.at(-1)).toMatchObject({ kind: "checkpoint", startOn: "2027-01-28" });
    }
    expect(getStudyCycleView(repos, profileId, today)?.calendar.endOn).toBe("2027-01-29");
  });

  it("考试早于预约日期时暂停自动排课，重选开始日后才恢复", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 8, 12));
    const today = "2027-01-08";
    expect(startStudyCycle(repos, profileId, startOn, today).ok).toBe(true);
    updateGoal(repos, profileId, {
      examName: "CET-6", examDate: "2027-01-15", targetScore: 500, examCountdownPaused: false,
    });
    expect(getTodayView(repos, profileId, today)).toMatchObject({ cyclePause: "canceled", nextTask: null });
    expect(getTodayView(repos, profileId, startOn).nextTask).toBeNull();
    expect(startStudyCycle(repos, profileId, today, today).ok).toBe(true);
    expect(getTodayView(repos, profileId, today).cyclePause).toBeNull();
    expect(getStudyCycleView(repos, profileId, today)?.calendar.endOn).toBe("2027-01-14");
  });

  it("专项阶段的最后一天已经练过，不能把今天又算成未来的第二天", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    expect(startStudyCycle(repos, profileId, startOn, startOn).ok).toBe(true);
    const last = "2027-01-30";
    const item = getTodayView(repos, profileId, last).nextTask!;
    repos.plan.completeTask(item.task.id, new Date(2027, 0, 30, 11).toISOString());
    const view = getStudyCycleView(repos, profileId, last)!;
    expect(view.evidence.phases[1]).toMatchObject({ activeToday: true, activeDays: 1 });
    expect(view.risk).toBe(true);
    expect(view.message).toContain("还要练 1 天");
  });

  it("最后一个学习日临时没空，休息日不催补，次日如期结算", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    expect(startStudyCycle(repos, profileId, startOn, startOn).ok).toBe(true);
    expect(setAvailableMinutes(repos, profileId, 0, "2027-02-13").ok).toBe(true);
    expect(getStudyCycleView(repos, profileId, "2027-02-13")?.calendar.remainingMinutes).toBe(0);
    expect(getTodayView(repos, profileId, endOn).nextTask).toBeNull();
    const final = getStudyCycleView(repos, profileId, endOn)!;
    expect(final.action).toBeNull();
    expect(final.message).toContain("未达成的目标会列入小结");
    expect(getStudyCycleView(repos, profileId, "2027-02-15")?.milestones.at(-1)?.status).toBe("missed");
  });

  it("复测周全休会提前预警，不等到最后一天才说排不下", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    repos.learner.updatePreferences(profileId, {
      weekdayMinutes: 60, weekendMinutes: 120,
      restDates: ["2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11", "2027-02-12", "2027-02-13"],
    });
    expect(startStudyCycle(repos, profileId, startOn, startOn).ok).toBe(true);
    const view = getStudyCycleView(repos, profileId, startOn)!;
    expect(view.message).toContain("复测阶段目前排不下");
    expect(view.action?.href).toBe("/settings#study-weekly-rest");
  });

  it("更换预约日期时今日计划写入失败，会保留原预约和当天安排", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    const today = "2027-01-11";
    expect(startStudyCycle(repos, profileId, startOn, today).ok).toBe(true);
    const previous = repos.studyCycles.getLatest(profileId);
    const plan = repos.plan.getPlan(profileId, today);
    vi.spyOn(repos.plan, "savePlan").mockImplementationOnce(() => { throw new Error("写入失败"); });
    expect(() => startStudyCycle(repos, profileId, today, today, startOn)).toThrow("写入失败");
    expect(repos.studyCycles.getLatest(profileId)).toEqual(previous);
    expect(repos.plan.getPlan(profileId, today)).toEqual(plan);
  });

  it("未开始的日期可以主动改，开始后只能按同一截止日执行", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    const today = "2027-01-10";
    expect(startStudyCycle(repos, profileId, startOn, today).ok).toBe(true);
    expect(getStudyCycleView(repos, profileId, today)?.calendar.state).toBe("upcoming");
    expect(startStudyCycle(repos, profileId, "2027-01-19", today, startOn).ok).toBe(true);
    expect(startStudyCycle(repos, profileId, startOn, today, startOn).ok).toBe(false);
    expect(getStudyCycleView(repos, profileId, startOn)?.calendar.startOn).toBe("2027-01-19");
  });

  it("准备新题作首测和复测，先保住同题型另一份试卷，最后一周不被补做挤走", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    for (const year of [2023, 2024]) {
      writeFixturePackage(root, "paper-" + year, buildFixturePackage({ id: "fixture-cet6-" + year + "-12-set1", year }));
    }
    expect(runImport(repos).written).toBe(2);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 18, 12));
    expect(startStudyCycle(repos, profileId, startOn, startOn).ok).toBe(true);
    const baseline = answerReading({ repos, profileId }, getTodayView(repos, profileId, startOn).nextTask!);
    expect(getStudyCycleView(repos, profileId, startOn)?.milestones[0].status).toBe("met");
    for (const date of ["2027-01-19", "2027-01-25", "2027-02-01"]) {
      const tasks = getTodayView(repos, profileId, date).tasks;
      expect(tasks.some(({ candidate }) => candidate && candidate.paperId !== baseline.paperId &&
        candidate.sectionType === baseline.sectionType)).toBe(false);
    }
    vi.setSystemTime(new Date(2027, 1, 8, 12));
    const checkpoint = answerReading({ repos, profileId }, getTodayView(repos, profileId, "2027-02-08").nextTask!);
    expect(checkpoint.paperId).not.toBe(baseline.paperId);
    expect(checkpoint.sectionType).toBe(baseline.sectionType);
    const final = getStudyCycleView(repos, profileId, "2027-02-15")!;
    expect(final.evidence.comparable).toBe(true);
    expect(final.milestones[3].status).toBe("met");
    expect(final.milestones[1].status).toBe("missed");
  });

  it("逐日模拟寒假四周，照常练习和临时休息后仍能完成四项目标并拿到新卷对照", () => {
    using db = createTestDb();
    const learner = setup(db);
    const { repos, profileId } = learner;
    for (const year of [2021, 2022, 2023, 2024]) {
      writeFixturePackage(root, "paper-" + year, buildFixturePackage({ id: "fixture-cet6-" + year + "-12-set1", year }));
    }
    expect(runImport(repos).written).toBe(4);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 18, 12));
    expect(startStudyCycle(repos, profileId, startOn, startOn).ok).toBe(true);
    const rest: string[] = [];
    let budget = 0;
    for (let day = 0; day < 28; day++) {
      const date = addDays(startOn, day);
      vi.setSystemTime(new Date(2027, 0, 18 + day, 12));
      if (date === "2027-01-28") setAvailableMinutes(repos, profileId, 0, date);
      const view = getTodayView(repos, profileId, date);
      expect(view.plannedMinutes, date).toBeLessThanOrEqual(view.availableMinutes);
      budget += view.availableMinutes;
      if (!view.availableMinutes) {
        expect(view.nextTask).toBeNull();
        rest.push(date);
        continue;
      }
      const cycle = getStudyCycleView(repos, profileId, date)!;
      expect(cycle.calendar.endOn).toBe(endOn);
      if (day === 7) expect(cycle.milestones[1].target).toContain("建议优先练这一类");
      if ([0, 14, 21].includes(day)) expect(view.nextTask?.candidate?.lastRunStatus).toBeNull();
      // 只要当天排到阅读就交卷，故意消耗可用材料，检验保留给后续阶段的卷子。
      for (const item of view.tasks) {
        if (item.candidate && !item.canonicalDuplicate && item.contentReady && item.task.status === "pending") {
          answerReading(learner, item, day === 0);
        }
      }
    }
    expect(rest).toEqual(["2027-01-24", "2027-01-28", "2027-01-31", "2027-02-06", "2027-02-07", "2027-02-14"]);
    expect(budget).toBe(25 * 60);
    const result = getStudyCycleView(repos, profileId, "2027-02-15")!;
    expect(result.evidence.comparable).toBe(true);
    expect(result.evidence.baseline?.correct).toBeLessThan(result.evidence.checkpoint!.correct);
    expect(result.milestones.map((item) => item.status)).toEqual(["met", "met", "met", "met"]);
    expect(getTodayView(repos, profileId, "2027-02-15").nextTask).toBeNull();
  });

  it("没有合适试卷或剩余时间不足时给出具体调整入口", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    expect(startStudyCycle(repos, profileId, startOn, startOn).ok).toBe(true);
    expect(getStudyCycleView(repos, profileId, startOn)).toMatchObject({
      risk: true, action: { href: "/practice/papers" },
    });
    repos.learner.updatePreferences(profileId, { weekdayMinutes: 0, weekendMinutes: 0 });
    const limited = getStudyCycleView(repos, profileId, "2027-02-12")!;
    expect(limited.calendar.remainingMinutes).toBe(0);
    expect(limited).toMatchObject({ risk: true, action: { href: "/settings#study-weekly-rest" } });
  });
});
