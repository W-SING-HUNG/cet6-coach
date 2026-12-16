import { describe, expect, it } from "vitest";
import { createTestDb } from "@/db/client";
import { assessMocks } from "@/domain/full-mock";
import { intensiveTasks, mockFocus } from "@/domain/intensive-plan";
import { mockGuidance } from "@/domain/mock-guidance";
import type { FullMockResult } from "@/domain/models";
import { buildStudyCycleCalendar } from "@/domain/study-cycle";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { coachHome } from "@/services/coach";
import { getStudyCycleView } from "@/services/study-cycle";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";

const startOn = "2027-01-18";
const endOn = "2027-02-28";
const today = "2027-02-22";
const first: FullMockResult = {
  paper: "A 卷", date: "2027-02-16", cycleId: "one", fresh: true, strict: true,
  elapsedMinutes: 130, listening: 21, reading: 27, writingPassed: true, translationPassed: true,
};
const last = { ...first, paper: "B 卷", date: "2027-02-20", listening: 22, reading: 25 };
const calendar = buildStudyCycleCalendar({
  startOn, endOn, today, intensiveMinutes: 180, preferences: { weekdayMinutes: 60, weekendMinutes: 120 },
});

function schedule(results: FullMockResult[]) {
  return intensiveTasks({
    calendar, today, results, budget: 180, done: [], reviews: [], readingTask: null, mock: undefined, targetScore: 600,
  });
}

describe("用同一份证据解释排课、短课和减量建议", () => {
  it.each([{ strict: false }, { fresh: false }, { elapsedMinutes: 30 }, { elapsedMinutes: 131 }])(
    "最近一次不满足整卷条件 %j，保留自报成绩，不拿它或更早的低分判弱项", (issue) => {
      const bad = { ...last, ...issue };
      expect(mockFocus(bad, 600)).toBeNull();
      const guidance = mockGuidance([first, bad], today, 600);
      expect(guidance).toMatchObject({ kind: "excluded", focus: null });
      expect(schedule([first, bad])).toEqual(schedule([]));
      const result = assessMocks([first, bad], endOn, first.date, 600);
      expect(result.checks.at(-1)?.issues.length).toBeGreaterThan(0);
      expect(result.ready).toBe(false);
    },
  );

  it("只有一次记录时列出缺口和验证方法，听力连续未过线时优先复测重复出现的问题", () => {
    expect(mockGuidance([last], today, 600)).toMatchObject({ kind: "single", focus: "reading" });
    const advice = mockGuidance([last, first], today, 600);
    expect(advice).toMatchObject({ kind: "repeated", focus: "listening" });
    expect(advice.reason).toContain("21/25");
    expect(advice.reason).toContain("22/25");
    expect(advice.reason).toContain("23/25");
    expect(schedule([first, last]).find((task) => task.skill === "listening")?.estimatedMinutes).toBe(55);
    expect(mockGuidance([last, first], today, 500)).toMatchObject({ kind: "met", focus: null });
  });

  it("隔太近、不同轮次、中间一次无效、两次缺口不同，都不宣称连续失手", () => {
    for (const prior of [{ ...first, date: "2027-02-19" }, { ...first, cycleId: "prior" },
      { ...first, strict: false }, { ...first, listening: 25, reading: 30 }]) {
      expect(mockGuidance([prior, last], today, 600).kind).toBe("single");
    }
    const repeated = { ...last, paper: "Ａ\u200b卷" };
    expect(mockGuidance([first, repeated], today, 600).kind).toBe("excluded");
    expect(mockGuidance([first, { ...last, paper: "C", date: "2027-02-18", fresh: false }, last], today, 600).kind).toBe("single");
  });

  it("忽略未来成绩，过期成绩不能决定今日训练，未复核的写译只提示核对", () => {
    expect(mockGuidance([first, last], "2027-02-18", 600)).toMatchObject({ kind: "single", focus: "listening" });
    const old = { ...last, date: startOn };
    expect(mockGuidance([old], today, 600)).toMatchObject({ kind: "stale", focus: null });
    expect(schedule([old])).toEqual(schedule([]));
    const pending = { ...first, listening: 25, writingPassed: false };
    expect(mockGuidance([pending], today, 600)).toMatchObject({ kind: "review", focus: null });
    expect(schedule([pending]).some((task) => task.rationale.includes("写作问题"))).toBe(false);
  });

  it("验收逐卷标注排除和差距，不能把已达标的上轮成绩沿用成当前减量建议", () => {
    const pair = [first, last].map((row) => ({ ...row, listening: 24, reading: 28 }));
    const qualified = assessMocks(pair, endOn, first.date, 600, "2027-03-19");
    expect(qualified).toMatchObject({ ready: true, canReduce: true, reviewOn: "2027-03-20" });
    const expired = assessMocks(pair, endOn, first.date, 600, "2027-03-20");
    expect(expired).toMatchObject({ ready: true, canReduce: false });
    expect(expired.message).toContain("复测");
    expect(assessMocks([first, last], endOn, first.date, 600).checks.at(-1)?.issues.join("，")).toContain("听力还差 1 题");
    expect(assessMocks(pair, endOn, first.date, 600, first.date).qualifying).toBe(1);
  });

  it("短课和阶段判断采用本轮相同依据，短时自测和过期结果不触发专项推荐", () => {
    using db = createTestDb();
    const repos = createSqliteRepositories(db);
    const learner = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, targetScore: 600, examCountdownPaused: true });
    if (!learner.ok) throw new Error(learner.error);
    const id = learner.profile.id;
    const cycle = repos.studyCycles.create(id, { startOn, endOn, intensiveMinutes: 180 });
    for (const row of [first, last]) repos.studyCycles.saveMock(id, { ...row, cycleId: cycle.id });
    const home = (date: string) => coachHome(repos, id, date, null);
    expect(home(today).pick?.track).toBe("listening");
    expect(getStudyCycleView(repos, id, today)?.intensive?.guidance.reason).toContain("21/25");
    repos.studyCycles.saveMock(id, { ...last, cycleId: cycle.id, elapsedMinutes: 30 });
    expect(home(today).pick?.track).toBe("grammar");
    expect(home("2027-04-01").pick?.track).toBe("grammar");
  });
});

describe("建议和验收不互相矛盾", () => {
  it.each([[500, 20, 24], [600, 23, 27]])("穷举目标 %i 下全部听读题数，达线不加练，未达线只推荐有缺口的科目", (target, l, r) => {
    for (let listening = 0; listening <= 25; listening++) {
      for (let reading = 0; reading <= 30; reading++) {
        const pair = [first, last].map((row) => ({ ...row, listening, reading }));
        const advice = mockGuidance(pair, today, target);
        const assessment = assessMocks(pair, endOn, first.date, target, today);
        const passed = listening >= l && reading >= r;
        const position = [target, listening, reading].join("/");
        expect(assessment.canReduce, position).toBe(passed);
        expect(advice.kind, position).toBe(passed ? "met" : "repeated");
        if (!passed) {
          expect(advice.focus, position).toBe(
            Math.max(0, l - listening) * 30 >= Math.max(0, r - reading) * 25 ? "listening" : "reading",
          );
        } else expect(advice.focus, position).toBeNull();
      }
    }
  });

  it("最近两次都达线但日期相邻，单卷通过不能触发减量", () => {
    const early = { ...first, date: "2027-02-19" };
    const assessment = assessMocks([early, last], endOn, first.date, 500, today);
    expect(assessment).toMatchObject({ ready: false, qualifying: 2, canReduce: false });
    expect(assessment.message).toContain("只相隔 1 天");
  });
});
