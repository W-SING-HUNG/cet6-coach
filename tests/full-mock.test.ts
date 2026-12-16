import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import { assessMocks } from "@/domain/full-mock";
import type { FullMockResult } from "@/domain/models";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { saveFullMock } from "@/services/full-mock";

const startOn = "2027-01-18";
const endOn = "2027-02-28";
const today = "2027-02-19";
const first: FullMockResult = {
  cycleId: "winter", date: "2027-02-15", paper: "A 卷", elapsedMinutes: 130,
  listening: 20, reading: 24, fresh: true, strict: true, writingPassed: true, translationPassed: true,
};
const last = { ...first, date: "2027-02-18", paper: "B 卷" };

describe("整卷验收", () => {
  it("包括最后十四天的首日，刚好相隔三天、各项达到下限也有效", () => {
    expect(assessMocks([last, first], endOn)).toMatchObject({ ready: true, qualifying: 2 });
    expect(assessMocks([last, first], endOn, "2027-02-16")).toMatchObject({ ready: false, qualifying: 1 });
    expect(assessMocks([{ ...first, date: "2027-02-14" }, last], endOn)).toMatchObject({ ready: false, qualifying: 1 });
    expect(assessMocks([{ ...last, date: "2027-03-01" }], endOn)).toMatchObject({ ready: false, qualifying: 0 });
  });

  it("不得跳过最近一次失手并选取高分，超时、非新卷和写译未复核均不满足条件", () => {
    for (const issue of [
      { strict: false }, { fresh: false }, { elapsedMinutes: 131 }, { elapsedMinutes: 29 }, { listening: 19 }, { reading: 23 },
      { writingPassed: false }, { translationPassed: false },
    ]) {
      const third = { ...first, date: "2027-02-24", paper: "C 卷", ...issue };
      expect(assessMocks([third, first, last], endOn)).toMatchObject({ ready: false, qualifying: 1 });
    }
  });

  it("两次间隔不足、同卷异名、不同轮次不会给出低强度维持建议", () => {
    for (const patch of [{ date: "2027-02-17" }, { paper: "ａ卷" }, { paper: "ａ\u200b卷" }, { cycleId: "other" }]) {
      expect(assessMocks([first, { ...last, ...patch }], endOn).ready).toBe(false);
    }
  });

  it("前期用过的卷在验收期再次出现，即便勾选新卷也不计入达标", () => {
    const baseline = { ...last, date: startOn, paper: "Ｂ\u200b 卷" };
    expect(assessMocks([last, baseline, first], endOn, first.date)).toMatchObject({ ready: false, qualifying: 1 });
  });
});

function setup(db: ReturnType<typeof createTestDb>, intensive = true) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(today + "T17:30:00"));
  const repos = createSqliteRepositories(db);
  const learner = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, examCountdownPaused: true });
  if (!learner.ok) throw new Error(learner.error);
  const profileId = learner.profile.id;
  const cycle = repos.studyCycles.create(profileId, { startOn, endOn, intensiveMinutes: intensive ? 180 : null });
  const record = { ...first, cycleId: cycle.id, date: today };
  const plan = repos.plan.savePlan(profileId, {
    date: today, availableMinutes: 180, plannedForMinutes: 160, notes: [], warnings: [],
    generatedBy: "deterministic_planner",
    tasks: ["mock", "listening"].map((key, index) => ({
      kind: "guided_drill", skill: "reading", title: key, rationale: "自备练习",
      priority: "core", estimatedMinutes: index === 0 ? 130 : 30, status: "pending", order: index,
      contentRef: { contentType: "guided_drill", contentId: key },
    })),
  });
  return { repos, profileId, record, taskId: plan.tasks[0].id, otherId: plan.tasks[1].id };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("自报整卷与今日任务", () => {
  it("从阶段页登记也会完成当天模拟，重复提交或改分只更新一份结果，能力证据保持独立", () => {
    using db = createTestDb();
    const { repos, profileId, record, taskId } = setup(db);
    const initial = { ...record, writingPassed: false };
    expect(saveFullMock(repos, profileId, today, initial)).toEqual({ ok: true });
    expect(repos.plan.getTask(taskId)?.status).toBe("completed");
    expect(repos.plan.getPlan(profileId, today)?.tasks).toContainEqual(expect.objectContaining({
      status: "pending", contentRef: { contentType: "guided_drill", contentId: "correction" },
    }));
    const modified = { ...record, elapsedMinutes: 127, listening: 22 };
    expect(saveFullMock(repos, profileId, today, modified, taskId, initial)).toEqual({ ok: true });
    const saved = repos.plan.getPlan(profileId, today);
    expect(saveFullMock(repos, profileId, today, modified, taskId, initial)).toEqual({ ok: true });
    expect(saveFullMock(repos, profileId, today, modified, taskId)).toEqual({ ok: true });
    expect(repos.plan.getPlan(profileId, today)).toEqual(saved);
    expect(repos.studyCycles.listMocks(profileId)).toEqual([modified]);
    expect(repos.records.listRecentSessions(profileId, 10)).toMatchObject([
      { taskId, kind: "guided_drill", durationMinutes: 127, correctCount: 0, totalCount: 0 },
    ]);
    expect(repos.records.getSkillEvidence(profileId)).toEqual({});
  });

  it("并行登记、订正时旧页面不能覆盖新成绩或恢复已经失效的达标状态", () => {
    using db = createTestDb();
    const { repos, profileId, record } = setup(db);
    const previous = { ...record, date: first.date, paper: last.paper };
    expect(saveFullMock(repos, profileId, today, previous).ok).toBe(true);
    expect(saveFullMock(repos, profileId, today, record).ok).toBe(true);
    expect(assessMocks(repos.studyCycles.listMocks(profileId), endOn).ready).toBe(true);
    const revised = { ...record, writingPassed: false, elapsedMinutes: 140 };
    expect(saveFullMock(repos, profileId, today, revised, undefined, record).ok).toBe(true);
    const currentPlan = repos.plan.getPlan(profileId, today);
    const stale = { ...record, reading: 28 };
    for (const snapshot of [undefined, record, previous]) {
      expect(saveFullMock(repos, profileId, today, stale, undefined, snapshot)).toMatchObject({
        ok: false, error: expect.stringContaining("刷新"),
      });
    }
    expect(repos.plan.getPlan(profileId, today)).toEqual(currentPlan);
    expect(repos.records.listRecentSessions(profileId, 10)).toMatchObject([{ durationMinutes: 140 }]);
    expect(repos.studyCycles.listMocks(profileId)).toEqual([previous, revised]);
    expect(assessMocks(repos.studyCycles.listMocks(profileId), endOn).ready).toBe(false);
  });

  it("补录历史日期和到期后登记均不完成当日任务，也不补造训练时长", () => {
    using db = createTestDb();
    const { repos, profileId, record, taskId } = setup(db);
    const old = { ...record, date: "2027-02-09" };
    expect(saveFullMock(repos, profileId, today, old, taskId).ok).toBe(false);
    expect(saveFullMock(repos, profileId, today, old).ok).toBe(true);
    expect(saveFullMock(repos, profileId, "2027-03-06", { ...record, paper: "B 卷" }).ok).toBe(true);
    expect(repos.studyCycles.listMocks(profileId)).toHaveLength(2);
    expect(repos.plan.getPlan(profileId, today)?.tasks.every((task) => task.status === "pending")).toBe(true);
    expect(repos.plan.getPlan(profileId, "2027-03-06")).toBeNull();
    expect(repos.records.listRecentSessions(profileId, 10)).toEqual([]);
  });

  it("同日不覆盖另一份卷，其他日期不能靠全角、空格或大小写重复登记", () => {
    using db = createTestDb();
    const { repos, profileId, record } = setup(db);
    expect(saveFullMock(repos, profileId, today, record).ok).toBe(true);
    expect(saveFullMock(repos, profileId, today, { ...record, paper: "B卷" }).ok).toBe(false);
    expect(saveFullMock(repos, profileId, today, { ...record, paper: "ａ卷", date: "2027-02-16" }).ok).toBe(false);
    expect(saveFullMock(repos, profileId, today, { ...record, paper: "Ａ\u200b 卷\u200e", date: "2027-02-16" }).ok).toBe(false);
    expect(repos.studyCycles.listMocks(profileId)).toEqual([record]);
  });

  it("旧记录卷名含不可见字符时仍能订正，新增记录不能以此重复登记", () => {
    using db = createTestDb();
    const { repos, profileId, record } = setup(db);
    const old = { ...record, date: first.date, paper: "Ａ\u200b 卷" };
    repos.studyCycles.saveMock(profileId, old);
    expect(saveFullMock(repos, profileId, today, record).ok).toBe(false);
    const corrected = { ...old, reading: 22 };
    expect(saveFullMock(repos, profileId, today, corrected, undefined, old)).toEqual({ ok: true });
    expect(repos.studyCycles.listMocks(profileId)).toEqual([corrected]);
    expect(repos.records.listRecentSessions(profileId, 10)).toEqual([]);
  });

  it("拒绝空值、非法值、错人、错任务、错轮次和超过当天的记录，合法零分可保存", () => {
    using db = createTestDb();
    const { repos, profileId, record, taskId, otherId } = setup(db);
    for (const patch of [
      { paper: " " }, { paper: "\u200b\u200e" }, { listening: "" }, { reading: null }, { elapsedMinutes: 0 }, { elapsedMinutes: 361 },
      { reading: 31 }, { reading: 19.3 }, { listening: 26 }, { strict: "false" }, { fresh: 1 },
      { date: "2027-01-17" }, { date: "2027-02-20" }, { cycleId: "stale" },
    ]) expect(saveFullMock(repos, profileId, today, { ...record, ...patch }).ok).toBe(false);
    expect(saveFullMock(repos, "unknown", today, record, taskId).ok).toBe(false);
    expect(saveFullMock(repos, profileId, today, record, otherId).ok).toBe(false);
    expect(repos.studyCycles.listMocks(profileId)).toHaveLength(0);
    expect(repos.plan.getTask(taskId)?.status).toBe("pending");
    expect(saveFullMock(repos, profileId, today, { ...record, reading: 0, listening: 0 }, taskId).ok).toBe(true);
  });

  it("普通轮次和已换轮的旧表单不能写入成绩", () => {
    using db = createTestDb();
    const { repos, profileId, record } = setup(db, false);
    expect(saveFullMock(repos, profileId, today, record).ok).toBe(false);
    const later = repos.studyCycles.create(profileId, { startOn: "2027-03-01", endOn: "2027-03-24", intensiveMinutes: 150 });
    repos.studyCycles.create(profileId, { startOn: "2027-03-25", endOn: "2027-04-17", intensiveMinutes: 150 });
    const stale = { ...record, cycleId: later.id, date: later.endOn };
    expect(saveFullMock(repos, profileId, "2027-04-17", stale).ok).toBe(false);
    expect(repos.studyCycles.listMocks(profileId)).toEqual([]);
  });

  it("存储失败时连同任务和计时一起回滚", () => {
    using db = createTestDb();
    const { repos, profileId, record, taskId } = setup(db);
    vi.spyOn(repos.studyCycles, "saveMock").mockImplementationOnce(() => { throw new Error("写入失败"); });
    expect(saveFullMock(repos, profileId, today, record, taskId).ok).toBe(false);
    expect(repos.plan.getTask(taskId)?.status).toBe("pending");
    expect(repos.records.listRecentSessions(profileId, 10)).toHaveLength(0);
  });

  it("成绩已写入但重排失败时，任务、计时、整卷记录一并回滚", () => {
    using db = createTestDb();
    const { repos, profileId, record, taskId } = setup(db);
    const original = repos.plan.getPlan(profileId, today);
    const replan = vi.spyOn(repos.plan, "savePlan").mockImplementationOnce(() => { throw new Error("重排失败"); });
    expect(saveFullMock(repos, profileId, today, record, taskId).ok).toBe(false);
    expect(replan).toHaveBeenCalledOnce();
    expect(repos.plan.getPlan(profileId, today)).toEqual(original);
    expect(repos.studyCycles.listMocks(profileId)).toEqual([]);
    expect(repos.records.listRecentSessions(profileId, 10)).toEqual([]);
  });
});
