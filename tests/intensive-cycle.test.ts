import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import type { FullMockResult } from "@/domain/models";
import { addDays, diffDays } from "@/lib/date";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { saveFullMock } from "@/services/full-mock";
import { setCycleDay } from "@/services/cycle-day";
import { getActiveGuidedDrill, submitGuidedDrill } from "@/services/guided-drill";
import { completeOnboarding, DEFAULT_ONBOARDING, updateGoal } from "@/services/onboarding";
import { ensurePlan, getTodayView, setAvailableMinutes } from "@/services/plan";
import { getStudyCycleView, startStudyCycle } from "@/services/study-cycle";

const startOn = "2027-01-18";
const endOn = "2027-02-28";
let contentRoot: string;

function visit(date: string) {
  vi.setSystemTime(new Date(`${date}T12:00:00`));
}

beforeEach(() => {
  contentRoot = mkdtempSync(join(tmpdir(), "cet6-intensive-"));
  vi.stubEnv("CET6_CONTENT_ROOT", contentRoot);
  vi.useFakeTimers({ toFake: ["Date"] });
  visit(startOn);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(contentRoot, { recursive: true, force: true });
});

function begin(db: ReturnType<typeof createTestDb>, minutes = 180, finish = endOn) {
  const repos = createSqliteRepositories(db);
  const result = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, examCountdownPaused: true });
  if (!result.ok) throw new Error(result.error);
  const profileId = result.profile.id;
  expect(startStudyCycle(repos, profileId, startOn, startOn, undefined, { minutes, endOn: finish })).toEqual({ ok: true });
  const cycleId = repos.studyCycles.getLatest(profileId)!.id;
  const view = (date: string) => getStudyCycleView(repos, profileId, date)!;
  const day = (date: string) => getTodayView(repos, profileId, date);
  function record(date: string, taskId: string, listening = 21) {
    const score: FullMockResult = {
      cycleId, date, paper: `模拟样卷 ${date}`, listening, reading: 25, fresh: true, strict: true,
      writingPassed: true, translationPassed: true, elapsedMinutes: 130,
    };
    expect(saveFullMock(repos, profileId, date, score, taskId)).toEqual({ ok: true });
  }
  return { repos, profileId, cycleId, view, day, record };
}

describe("寒假强化计划与每日训练", () => {
  it("计时后改变预算、重排或临时休息，今天已开始的分项都能接上，不预记时长", () => {
    using db = createTestDb();
    const { repos, profileId, day } = begin(db, 120);
    const reading = day(startOn).tasks.find(v => v.task.contentRef?.contentId === "reading")!.task;
    repos.plan.updateTaskStatus(reading.id, "in_progress", null);
    const stable = () => {
      const next = day(startOn);
      expect(next.nextTask?.task).toMatchObject({ ...reading, status: "in_progress", order: 0 });
      expect(next.completedMinutes).toBe(0);
      expect(next.tasks.filter(v => v.task.contentRef?.contentId === "reading")).toHaveLength(1);
      expect(repos.records.getSessionForTask(profileId, reading.id)).toBeNull();
      return next;
    };
    for (const minutes of [90, 100, 120]) {
      expect(setAvailableMinutes(repos, profileId, minutes, startOn).ok).toBe(true);
      expect(stable().plannedMinutes).toBeLessThanOrEqual(minutes);
      ensurePlan(repos, profileId, startOn, { force: true });
      stable();
    }
    expect(setAvailableMinutes(repos, profileId, 5, startOn).ok).toBe(true);
    expect(stable().tasks).toHaveLength(1);
    expect(stable().warnings.join("")).toContain("已保留进行中的练习");
    expect(setAvailableMinutes(repos, profileId, 0, startOn).ok).toBe(true);
    expect(day(startOn)).toMatchObject({ tasks: [], plannedMinutes: 0, totalCount: 0, nextTask: null });
    const revision = repos.plan.getPlan(profileId, startOn)!.revisionCount;
    expect(day(startOn).restReason).toBe("no-time");
    expect(repos.plan.getPlan(profileId, startOn)!.revisionCount).toBe(revision);
    expect(getActiveGuidedDrill(repos, profileId, reading.id, startOn)).toBeNull();
    expect(setAvailableMinutes(repos, profileId, null, startOn).ok).toBe(true);
    stable();
    const report = { taskId: reading.id, elapsedMinutes: 18, resume: { stage: "review", position: "第 46 题" } };
    expect(submitGuidedDrill(repos, profileId, report).ok).toBe(true);
    expect(submitGuidedDrill(repos, profileId, report).ok).toBe(false);
    expect(day(startOn).completedMinutes).toBe(18);
    expect(day(startOn).completedCount).toBe(0);
  });

  it("临时加时先扣除已经开始的分项，整卷日和阶段日历使用同一个剩余额度", () => {
    using db = createTestDb();
    const { repos, profileId, day, view } = begin(db, 120);
    const reading = day(startOn).tasks.find(v => v.task.contentRef?.contentId === "reading")!.task;
    repos.plan.updateTaskStatus(reading.id, "in_progress", null);
    for (const room of [129, 130, 129]) {
      const minutes = reading.estimatedMinutes + room;
      expect(setAvailableMinutes(repos, profileId, minutes, startOn).ok).toBe(true);
      const daily = day(startOn);
      expect(daily.tasks.some(v => v.task.contentRef?.contentId === "mock")).toBe(room === 130);
      expect(view(startOn).intensive?.schedule.some(slot => slot.date === startOn)).toBe(room === 130);
      expect(daily.plannedMinutes).toBeLessThanOrEqual(minutes);
    }
  });

  it("切换 600 目标后，旧卷重新判定，日计划补弱和阶段补测同步，切回不丢原始成绩", () => {
    using db = createTestDb();
    const { repos, profileId, cycleId, view, day } = begin(db);
    const today = "2027-02-22";
    visit(today);
    const records = ["2027-02-17", "2027-02-20"].map((date) => ({
      cycleId, date, paper: date, listening: 22, reading: 27, fresh: true, strict: true,
      writingPassed: true, translationPassed: true, elapsedMinutes: 130,
    }));
    for (const item of records) expect(saveFullMock(repos, profileId, today, item).ok).toBe(true);
    const goal = repos.learner.getGoal(profileId)!;
    const change = (targetScore: number) => repos.transaction(() => {
      const updated = updateGoal(repos, profileId, {
        examName: goal.examName, examDate: goal.examDate, targetScore, examCountdownPaused: true,
      });
      if (updated.ok) ensurePlan(repos, profileId, today, { force: true });
      return updated;
    });
    expect(view(today).intensive!.assessment.ready).toBe(true);
    expect(change(600).ok).toBe(true);
    const high = view(today);
    expect(high.intensive!.assessment).toMatchObject({ ready: false, qualifying: 0 });
    expect(high.intensive!.schedule.filter((slot) => slot.retry && slot.date)).toHaveLength(2);
    expect(high.message).toContain("听力");
    expect(day(today).tasks.some(({ task }) => task.skill === "listening" && task.estimatedMinutes === 55)).toBe(true);
    expect(change(500).ok).toBe(true);
    expect(view(today).intensive!.assessment.ready).toBe(true);
    expect(repos.studyCycles.listMocks(profileId)).toEqual(records);
  });

  it("逐日完成六周练习，按日预算练齐四项，只有两次独立验收都达标后才推荐维持", () => {
    using db = createTestDb();
    const { repos, profileId, cycleId, view, day, record } = begin(db);
    const preview = view(startOn);
    expect(preview.calendar.totalAvailableMinutes).toBe(102 * 60);
    const slots = preview.intensive!.schedule;
    expect(slots.map(({date}) => date)).toEqual(["2027-01-18", "2027-02-08", "2027-02-17", "2027-02-24"]);
    expect(slots.map((slot) => slot.phase)).toEqual(["baseline", "transfer", "checkpoint", "checkpoint"]);
    const mocks: string[] = [];
    const rest: string[] = [];
    const trained = new Set<string>();
    for (let date = startOn; date <= endOn; date = addDays(date, 1)) {
      visit(date);
      const plan = day(date);
      if (plan.availableMinutes === 0) {
        expect(plan.tasks, date).toHaveLength(0);
        rest.push(date);
        continue;
      }
      expect(plan.availableMinutes, date).toBe(180);
      expect(plan.plannedMinutes, date).toBeLessThanOrEqual(180);
      expect(plan.tasks.reduce((sum, item) => sum + item.task.estimatedMinutes, 0)).toBe(plan.plannedMinutes);
      expect(plan.nextTask, date).not.toBeNull();
      for (const { task, contentReady } of plan.tasks) {
        expect(contentReady, task.title).toBe(true);
        expect(task.contentRef?.contentType).toBe("guided_drill");
        const kind = task.contentRef!.contentId;
        if (kind === "mock") {
          expect(task.estimatedMinutes).toBe(130);
          record(date, task.id);
          mocks.push(date);
          const current = view(date).intensive!;
          expect(current.results).toHaveLength(mocks.length);
          expect(current.assessment.qualifying).toBe(Math.max(0, mocks.length - 2));
          expect(current.assessment.ready).toBe(mocks.length === 4);
        } else {
          trained.add(kind);
          expect(submitGuidedDrill(repos, profileId, {
            taskId: task.id, elapsedMinutes: task.estimatedMinutes,
            reflection: "混淆了两个近义表达", nextStep: "明天遮住答案重做",
          })).toEqual({ ok: true });
        }
      }
      expect(day(date).nextTask, date).toBeNull();
    }
    expect(rest).toEqual(["2027-01-24", "2027-01-31", "2027-02-05", "2027-02-06", "2027-02-07",
      "2027-02-14", "2027-02-21", "2027-02-28"]);
    expect([...trained]).toEqual(expect.arrayContaining(["listening", "reading", "writing", "translation"]));
    expect(mocks).toEqual(slots.map((slot) => slot.date));
    expect(diffDays(mocks[2], mocks[3])).toBeGreaterThanOrEqual(3);
    const after = addDays(endOn, 1);
    visit(after);
    const ended = getStudyCycleView(createSqliteRepositories(db), profileId, after)!;
    expect(ended.evidence.phases.reduce((sum, phase) => sum + phase.activeDays, 0)).toBe(34);
    expect(ended.calendar).toMatchObject({ state: "ended", endOn, remainingMinutes: 0 });
    expect(ended.intensive).toMatchObject({ cycleId, assessment: { ready: true } });
    expect(day(after)).toMatchObject({ cyclePause: "ended", nextTask: null });
    expect(repos.learner.getProfile()?.preferences.weekdayMinutes).toBe(DEFAULT_ONBOARDING.weekdayMinutes);
  });

  it("模考当日临时休息，撤掉旧任务，在同一阶段下一学习日再排，保留固定截止日", () => {
    using db = createTestDb();
    const { repos, profileId, day, view, record } = begin(db);
    expect(day(startOn).nextTask?.task.contentRef?.contentId).toBe("mock");
    expect(setAvailableMinutes(repos, profileId, 0, startOn).ok).toBe(true);
    expect(day(startOn).nextTask).toBeNull();
    const next = addDays(startOn, 1);
    const updated = view(startOn);
    expect(updated.calendar).toMatchObject({ endOn, totalAvailableMinutes: 99 * 60 });
    expect(updated.intensive!.schedule[0]).toMatchObject({ phase: "baseline", date: next });
    visit(next);
    const task = day(next).nextTask!.task;
    expect(task.contentRef?.contentId).toBe("mock");
    record(next, task.id, 12);
    expect(setAvailableMinutes(repos, profileId, 0, next).ok).toBe(true);
    expect(day(next)).toMatchObject({ nextTask: null, completedCount: 1 });
    expect(view(next).intensive!.results).toHaveLength(1);
    const short = addDays(next, 1);
    visit(short);
    expect(setAvailableMinutes(repos, profileId, 20, short).ok).toBe(true);
    expect(day(short).plannedMinutes).toBeLessThanOrEqual(20);
    expect(day(short).nextTask?.task.contentRef?.contentId).toBe("listening");
    expect(view(short).calendar.endOn).toBe(endOn);
  });

  it("考期提前只重排剩余日期，保留摸底记录，改回较晚考期也不向后延长", () => {
    using db = createTestDb();
    const { repos, profileId, cycleId, day, view, record } = begin(db);
    record(startOn, day(startOn).nextTask!.task.id);
    const date = "2027-01-29";
    visit(date);
    for (const examDate of ["2027-02-13", "2027-03-10"]) {
      expect(updateGoal(repos, profileId, {
        examName: "CET-6", examDate, targetScore: 500, examCountdownPaused: false,
      }).ok).toBe(true);
      const current = view(date);
      expect(current.calendar).toMatchObject({ endOn: "2027-02-12", intensiveMinutes: 180 });
      expect(current.intensive!.results).toMatchObject([{ cycleId, date: startOn }]);
      expect(current.intensive!.schedule[0]).toMatchObject({ date: startOn, recorded: true });
      expect(current.intensive!.schedule.every((slot) => !slot.date || slot.date <= current.calendar.endOn)).toBe(true);
      expect(current.intensive!.assessment.ready).toBe(false);
    }
    expect(day("2027-02-13").nextTask).toBeNull();
  });

  it("每天仅一小时，任务不超时，也不会挤入半套模考或给出达标判断", () => {
    using db = createTestDb();
    const { day, view } = begin(db, 60);
    const first = day(startOn);
    expect(first.plannedMinutes).toBeLessThanOrEqual(60);
    expect(first.nextTask).not.toBeNull();
    expect(first.tasks.some(({ task }) => task.contentRef?.contentId === "mock")).toBe(false);
    expect(view(startOn).intensive!.schedule.every((slot) => !slot.date)).toBe(true);
    expect(view(startOn).risk).toBe(true);
    expect(view(addDays(endOn, 1)).intensive!.assessment.ready).toBe(false);
  });

  it("只剩两天，即使单卷高分也没有第二次间隔验收的时间", () => {
    using db = createTestDb();
    const finish = addDays(startOn, 1);
    const { view, day, record } = begin(db, 180, finish);
    const slot = view(startOn).intensive!.schedule.filter((item) => item.date);
    expect(slot).toHaveLength(1);
    const date = slot[0].date!;
    visit(date);
    record(date, day(date).nextTask!.task.id);
    const assessment = view(addDays(finish, 1)).intensive!.assessment;
    expect(assessment).toMatchObject({ ready: false, qualifying: 1 });
  });
});

function attempt(cycleId: string, date: string): FullMockResult {
  return {
    cycleId, date, paper: `测试卷 ${date}`, listening: 20, reading: 24, elapsedMinutes: 130,
    fresh: true, strict: true, writingPassed: true, translationPassed: true,
  };
}

describe("学习时间与整卷记录联动", () => {
  it("同一训练改时间保留计时入口，已花 80 分钟后把总时间调到 90 只剩 10 分钟", () => {
    using db = createTestDb();
    const { day, profileId, repos } = begin(db, 120);
    const original = day(startOn).tasks.find((row) => row.task.contentRef?.contentId === "reading")!.task;
    expect(original.estimatedMinutes).toBe(30);
    expect(setAvailableMinutes(repos, profileId, 119, startOn).ok).toBe(true);
    expect(day(startOn).tasks.find((row) => row.task.id === original.id)?.task.estimatedMinutes).toBe(30);
    expect(submitGuidedDrill(repos, profileId, {
      taskId: original.id, elapsedMinutes: 80, reflection: "主旨没看懂", nextStep: "先看段首的主题句",
    })).toEqual({ ok: true });
    expect(day(startOn).plannedMinutes).toBeLessThanOrEqual(119);
    expect(setAvailableMinutes(repos, profileId, 90, startOn).ok).toBe(true);
    const updated = day(startOn);
    expect(updated.completedMinutes).toBe(80);
    expect(updated.tasks.find((item) => item.task.id === original.id)?.displayMinutes).toBe(80);
    expect(updated.plannedMinutes).toBe(90);
    expect(updated.nextTask?.displayMinutes).toBe(10);
    expect(setAvailableMinutes(repos, profileId, 40, startOn).ok).toBe(true);
    expect(day(startOn)).toMatchObject({ completedMinutes: 80, completedCount: 1, nextTask: null });
    expect(repos.records.getActivity(profileId, 1, startOn)[0].minutes).toBe(80);
  });

  it("先生成普通学习日再手动登记整卷，计入用时并自动缩减剩余任务，订正后仍只算一次", () => {
    using db = createTestDb();
    const { day, cycleId, profileId, repos } = begin(db);
    const today = "2027-01-25";
    visit(today);
    expect(day(today).tasks.some((row) => row.task.contentRef?.contentId === "mock")).toBe(false);
    const score = attempt(cycleId, today);
    expect(saveFullMock(repos, profileId, today, score)).toEqual({ ok: true });
    expect(day(today)).toMatchObject({ completedMinutes: 130, completedCount: 1, plannedMinutes: 180 });
    expect(day(today).nextTask?.task.contentRef?.contentId).toBe("correction");
    const changed = { ...score, elapsedMinutes: 157 };
    expect(saveFullMock(repos, profileId, today, changed, undefined, score)).toEqual({ ok: true });
    expect(saveFullMock(repos, profileId, today, changed, undefined, score)).toEqual({ ok: true });
    expect(day(today)).toMatchObject({ completedMinutes: 157, completedCount: 1, plannedMinutes: 180 });
    expect(day(today).nextTask?.displayMinutes).toBe(23);
    expect(repos.records.getActivity(profileId, 1, today)[0]).toMatchObject({ minutes: 157, sessions: 1 });
  });

  it("昨天已经完成的摸底今天才补录，会撤销今天的重复模考，今天不补记时间", () => {
    using db = createTestDb();
    const { day, view, cycleId, profileId, repos } = begin(db);
    const today = addDays(startOn, 1);
    visit(today);
    const original = day(today).nextTask!.task;
    expect(original.contentRef?.contentId).toBe("mock");
    expect(saveFullMock(repos, profileId, today, attempt(cycleId, startOn))).toEqual({ ok: true });
    expect(view(today).intensive!.schedule[0]).toMatchObject({ date: startOn, recorded: true });
    expect(day(today).tasks.some((row) => row.task.contentRef?.contentId === "mock")).toBe(false);
    expect(day(today).completedMinutes).toBe(0);
    expect(saveFullMock(repos, profileId, today, attempt(cycleId, today), original.id).ok).toBe(false);
    expect(repos.records.listRecentSessions(profileId, 10)).toHaveLength(0);
  });

  it("旧页面或跨日提交不能覆盖最新可用时间，类型错误也不能变成休息", () => {
    using db = createTestDb();
    const { day, profileId, repos } = begin(db);
    const expected = { date: startOn, minutes: 180 };
    expect(setAvailableMinutes(repos, profileId, 60, startOn, expected).ok).toBe(true);
    expect(setAvailableMinutes(repos, profileId, 0, startOn, expected).ok).toBe(false);
    expect(setAvailableMinutes(repos, profileId, 0, addDays(startOn, 1), expected).ok).toBe(false);
    for (const data of ["", false, [], 600.1]) {
      expect(setAvailableMinutes(repos, profileId, data as number, startOn).ok).toBe(false);
    }
    expect(day(startOn).availableMinutes).toBe(60);
    expect(repos.plan.getPlan(profileId, addDays(startOn, 1))).toBeNull();
  });
});

describe("单日预设与自动改期", () => {
  it("平时 60 分钟，提前选两天留足 130 分钟。当天才出题，并允许当日撤回", () => {
    using db = createTestDb();
    const { day, view, cycleId, repos, profileId } = begin(db, 60);
    const first = "2027-02-17";
    const last = "2027-02-21"; // 周日默认休息，自行增加可用时间。
    for (const date of [first, last]) {
      const change = { date, cycleId, minutes: 130, expectedMinutes: null };
      expect(setCycleDay(repos, profileId, startOn, change)).toEqual({ ok: true });
      expect(setCycleDay(repos, profileId, startOn, change)).toEqual({ ok: true });
      expect(repos.plan.getPlan(profileId, date)).toBeNull();
    }
    const restored = getStudyCycleView(createSqliteRepositories(db), profileId, startOn)!;
    expect(restored.intensive!.schedule.slice(-2).map((slot) => slot.date)).toEqual([first, last]);
    expect(restored.calendar.totalAvailableMinutes).toBe(34 * 60 + 70 + 130);
    visit(first);
    expect(day(first)).toMatchObject({ availableMinutes: 130, plannedMinutes: 130 });
    expect(day(first).nextTask!.task.contentRef?.contentId).toBe("mock");
    expect(setAvailableMinutes(repos, profileId, null, first).ok).toBe(true);
    expect(day(first).availableMinutes).toBe(60);
    expect(view(first).calendar.days.find((item) => item.date === first)?.availableMinutes).toBe(60);
    expect(view(first).risk).toBe(true);
    expect(view(first).calendar.endOn).toBe(endOn);
    visit(last);
    expect(day(last)).toMatchObject({ availableMinutes: 130, restReason: null });
    expect(setAvailableMinutes(repos, profileId, null, last).ok).toBe(true);
    expect(day(last)).toMatchObject({ restReason: "weekly-rest", nextTask: null });
  });

  it("普通日临时休息使验收顺延，原值比较防止覆盖，初一、跨轮、非法日期均不写入", () => {
    using db = createTestDb();
    const { view, cycleId, repos, profileId } = begin(db);
    const date = "2027-02-17";
    const change = { cycleId, date, minutes: 0, expectedMinutes: null };
    expect(setCycleDay(repos, profileId, startOn, change).ok).toBe(true);
    expect(view(startOn).intensive!.schedule[2].date).toBe("2027-02-18");
    for (const patch of [
      { date: "2027-02-06", minutes: 90 }, { date: "2027-02-30" }, { date: startOn }, { date: "2027-01-17" },
      { date: "2027-03-01" }, { cycleId: "old" }, { minutes: 30 }, { minutes: "180" }, { minutes: 0.5 },
      { minutes: -1 }, { minutes: 601 }, { expectedMinutes: undefined },
    ]) expect(setCycleDay(repos, profileId, startOn, { ...change, ...patch }).ok).toBe(false);
    expect(setCycleDay(repos, "someone", startOn, change).ok).toBe(false);
    expect(repos.studyCycles.listDayOverrides(profileId, cycleId)).toEqual([{ date, minutes: 0 }]);
    expect(setCycleDay(repos, profileId, startOn, { ...change, minutes: null, expectedMinutes: 0 }).ok).toBe(true);
    expect(view(startOn).intensive!.schedule[2].date).toBe(date);
  });

  it("未开始的预约改期后，同一天旧轮次的设置与旧页面不能覆盖新轮次", () => {
    using db = createTestDb();
    const { repos, profileId } = begin(db, 60, startOn);
    const today = "2027-01-19", future = "2027-01-25";
    visit(today);
    const options = { endOn, minutes: 180 };
    expect(startStudyCycle(repos, profileId, future, today, undefined, options).ok).toBe(true);
    const cycleId = repos.studyCycles.getLatest(profileId)!.id;
    const change = { cycleId, date: future, minutes: 0, expectedMinutes: null };
    expect(setCycleDay(repos, profileId, today, change).ok).toBe(true);
    expect(getStudyCycleView(repos, profileId, today)?.calendar.days[0].availableMinutes).toBe(0);
    expect(startStudyCycle(repos, profileId, future, today, future, { ...options, minutes: 90 }, cycleId).ok).toBe(true);
    expect(setCycleDay(repos, profileId, today, change).ok).toBe(false);
    expect(startStudyCycle(repos, profileId, future, today, future, options, cycleId).ok).toBe(false);
    expect(getStudyCycleView(repos, profileId, today)?.calendar.days[0].availableMinutes).toBe(90);
  });
});

describe("改期时整轮和今天一起保存", () => {
  it("未来空档减少使今天成为最后可用日，重排失败不留下半次修改", () => {
    using db = createTestDb();
    const { day, view, repos, profileId, cycleId } = begin(db, 60);
    const today = "2027-02-16";
    for (const date of ["2027-02-17", "2027-02-19", "2027-02-20"]) {
      expect(setCycleDay(repos, profileId, startOn, {
        cycleId, date, minutes: 130, expectedMinutes: null,
      }).ok).toBe(true);
    }
    visit(today);
    expect(setAvailableMinutes(repos, profileId, 130, today).ok).toBe(true);
    const plan = day(today);
    expect(plan.nextTask?.task.contentRef?.contentId).not.toBe("mock");
    const change = { cycleId, date: "2027-02-20", minutes: 0, expectedMinutes: 130 };
    const simulate = vi.spyOn(repos.plan, "savePlan").mockImplementationOnce(() => { throw new Error("模拟中断"); });
    expect(() => setCycleDay(repos, profileId, today, change)).toThrow("模拟中断");
    simulate.mockRestore();
    expect(day(today).nextTask?.task.id).toBe(plan.nextTask?.task.id);
    expect(view(today).intensive!.schedule.slice(-2).map((item) => item.date)).toEqual(["2027-02-17", "2027-02-20"]);
    expect(setCycleDay(repos, profileId, today, change)).toEqual({ ok: true });
    expect(view(today).intensive!.schedule.slice(-2).map((item) => item.date)).toEqual([today, "2027-02-19"]);
    expect(day(today).nextTask?.task.contentRef?.contentId).toBe("mock");
    expect(repos.plan.getPlan(profileId, change.date)).toBeNull();
  });
});
