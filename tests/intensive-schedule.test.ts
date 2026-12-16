import { describe, expect, it } from "vitest";
import { assessMocks, isAwaitingReview, mockGaps } from "@/domain/full-mock";
import { isTimedMock, mockFocus, mockSchedule, suggestMockDates } from "@/domain/intensive-plan";
import { buildStudyCycleCalendar } from "@/domain/study-cycle";
import type { FullMockResult } from "@/domain/models";
import { addDays, diffDays } from "@/lib/date";

const preferences = { weekdayMinutes: 60, weekendMinutes: 120 };
const winter = buildStudyCycleCalendar({
  startOn: "2027-01-18", today: "2027-01-18", endOn: "2027-02-28", preferences, intensiveMinutes: 180,
});

function score(date: string, changes?: Partial<FullMockResult>): FullMockResult {
  return {
    cycleId: "cycle", date, paper: date, fresh: true, strict: true, elapsedMinutes: 129,
    listening: 20, reading: 24, writingPassed: true, translationPassed: true, ...changes,
  };
}

describe("把最终验收的时间留出来", () => {
  it("低预算只建议改未来常规学习日，不挤占除夕、初一、周休、自选休息日和已有安排", () => {
    const startOn = "2027-02-04";
    const input = {
      startOn, today: startOn, endOn: "2027-02-14", preferences: { ...preferences, restDates: ["2027-02-08"] },
      overrides: new Map([["2027-02-09", 0], ["2027-02-10", 70]]),
    };
    const calendar = buildStudyCycleCalendar({ ...input, intensiveMinutes: 90 });
    expect(suggestMockDates(calendar, startOn)).toEqual(["2027-02-11"]);
    expect(calendar.days.every((day) => day.availableMinutes <= 90)).toBe(true);
    expect(suggestMockDates(buildStudyCycleCalendar({ ...input, intensiveMinutes: 130 }), startOn)).toEqual([]);
    expect(suggestMockDates(buildStudyCycleCalendar(input), startOn)).toEqual([]);
  });

  it("等写译复核时保留验收位置，无需再做第三份，但只有两份复核都通过才能减量", () => {
    const first = score("2027-02-16", { writingPassed: false });
    const second = score("2027-02-19", { translationPassed: false });
    const pending = [first, second];
    expect(mockSchedule(winter, first.date, pending).slice(-2)).toMatchObject([
      { date: first.date, recorded: true, awaitingReview: true }, { recorded: false, retry: false },
    ]);
    expect(mockSchedule(winter, second.date, pending).slice(-2)).toMatchObject([
      { date: first.date, recorded: true, awaitingReview: true }, { date: second.date, recorded: true, awaitingReview: true },
    ]);
    expect(assessMocks(pending, winter.endOn)).toMatchObject({
      qualifying: 0, canReduce: false, ready: false, message: expect.stringContaining("原记录"),
    });
    const pass = score(second.date);
    expect(assessMocks([first, pass], winter.endOn)).toMatchObject({ qualifying: 1, canReduce: false });
    expect(assessMocks([score(first.date), pass], winter.endOn)).toMatchObject({ qualifying: 2, canReduce: true });

    const failed = score(second.date, { translationPassed: false, reviewFailed: true });
    expect(isAwaitingReview(failed, [first, failed])).toBe(false);
    expect(assessMocks([pass, failed], winter.endOn).checks.at(-1)?.issues).toContain("翻译复核未通过");
    expect(mockSchedule(winter, failed.date, [first, failed]).slice(-2)
      .every((slot) => slot.retry && slot.date && !slot.recorded)).toBe(true);
  });

  it("听读未过当前标准、旧卷、超时、失去独立性都不能靠待批占用验收名额", () => {
    const first = score("2027-02-16");
    const last = score("2027-02-19", { listening: 23, reading: 27, writingPassed: false });
    expect(isAwaitingReview(last, [first, last], 600)).toBe(true);
    for (const change of [{ listening: 22 }, { reading: 26 }, { paper: first.paper }, { elapsedMinutes: 131 }, { strict: false }]) {
      const row = { ...last, ...change };
      expect(isAwaitingReview(row, [first, row], 600)).toBe(false);
      expect(mockSchedule(winter, row.date, [first, row], 0, 600).slice(-2).every((slot) => slot.retry)).toBe(true);
    }
  });

  it("半小时或不足两小时的自报记录保留用于复盘，不算完成整卷或验收", () => {
    for (const elapsedMinutes of [30, 119, 131]) {
      const first = score("2027-02-17", { elapsedMinutes });
      expect(isTimedMock(first)).toBe(false);
      expect(assessMocks([first, score("2027-02-20")], winter.endOn)).toMatchObject({ ready: false, qualifying: 1 });
    }
    expect(isTimedMock(score("2027-02-17", { elapsedMinutes: 120 }))).toBe(true);
    const early = score("2027-01-18", { elapsedMinutes: 30 });
    expect(mockSchedule(winter, early.date, [early])[0]).toMatchObject({ recorded: false, retry: true });
  });

  it("高目标按各科缺口补弱，听读都过线时再查写译，过线不代表预测分", () => {
    const first = score("2027-02-17", { listening: 22, reading: 25 });
    const last = score("2027-02-21", { listening: 23, reading: 27 });
    expect(assessMocks([first, last], winter.endOn, first.date, 599).ready).toBe(true);
    expect(assessMocks([first, last], winter.endOn, first.date, 600)).toMatchObject({ ready: false, qualifying: 1 });
    expect(mockGaps(first, 600)).toEqual({ listening: 1, reading: 2 });
    expect(mockFocus(first, 600)).toBe("reading");
    expect(mockFocus({ ...first, reading: 27 }, 600)).toBe("listening");
    expect(mockFocus({ ...last, translationPassed: false }, 610)).toBeNull();
    expect(mockFocus({ ...last, translationPassed: false, reviewFailed: true }, 610)).toBe("translation");
    expect(mockFocus(last, 600)).toBeNull();
    expect(assessMocks([{ ...first, listening: 23, reading: 27 }, last], winter.endOn, first.date, 650).ready).toBe(true);
    const slots = mockSchedule(winter, last.date, [first, last], 0, 600).slice(-2);
    expect(slots[0]).toMatchObject({ date: last.date, recorded: true });
    expect(slots[1]).toMatchObject({ date: "2027-02-24", retry: true });
  });

  it("两周短假宁可少一次中途检验，也不占用仅有的两次间隔验收", () => {
    const startOn = "2027-01-19";
    const calendar = buildStudyCycleCalendar({ startOn, today: startOn, endOn: "2027-02-01", preferences, intensiveMinutes: 180 });
    expect(mockSchedule(calendar, startOn, []).map((slot) => slot.date))
      .toEqual(["2027-01-19", null, "2027-01-29", "2027-02-01"]);
  });

  it("遍历 1～84 天假期和不同起始星期，只要有两个合规空档就一定排下两场", () => {
    for (let length = 1; length <= 84; length++) {
      for (let weekday = 0; weekday < 7; weekday++) {
        const startOn = addDays("2027-01-10", weekday);
        const calendar = buildStudyCycleCalendar({
          startOn, endOn: addDays(startOn, length - 1), today: startOn,
          preferences: { ...preferences, restDates: ["2027-02-02", "2027-02-03"] }, intensiveMinutes: 150,
        });
        const final = calendar.phases.at(-1)!;
        const free = calendar.days.filter((day) => day.date >= final.startOn && day.availableMinutes >= 130);
        const needed = !free.length ? 0 : diffDays(free[0].date, free.at(-1)!.date) >= 3 ? 2 : 1;
        const slots = mockSchedule(calendar, startOn, []).filter((slot) => slot.date);
        expect(slots.filter((slot) => slot.phase === "checkpoint")).toHaveLength(needed);
        for (const [i, slot] of slots.entries()) {
          expect(calendar.days.find((day) => day.date === slot.date)!.availableMinutes).toBeGreaterThanOrEqual(130);
          if (i > 0) expect(diffDays(slots[i - 1].date!, slot.date!)).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("最近一次失手要再做两套，原先的高分不会被拿来拼凑验收", () => {
    const first = score("2027-02-15");
    const failed = score("2027-02-18", { listening: 19 });
    const slots = mockSchedule(winter, failed.date, [failed, first]).slice(-2);
    expect(slots.every((slot) => slot.retry && !slot.recorded)).toBe(true);
    expect(slots.map((row) => row.date)).toEqual(["2027-02-22", "2027-02-25"]);
    const corrected = score(failed.date);
    expect(mockSchedule(winter, corrected.date, [corrected, first]).slice(-2).every((slot) => slot.recorded)).toBe(true);
  });

  it("两套离得太近只保留最近合格的一次，余下的补测不能挤到最后一天之后", () => {
    const first = score("2027-02-24");
    const second = score("2027-02-25");
    expect(mockSchedule(winter, second.date, [first, second]).slice(-2)).toMatchObject([
      { date: second.date, recorded: true }, { date: null, retry: true, recorded: false },
    ]);
  });

  it("非严格摸底不算完成，留足复盘时间后才补测。当天只剩129分钟也不能塞一套", () => {
    const first = score(winter.startOn, { strict: false });
    expect(mockSchedule(winter, first.date, [first])[0]).toMatchObject({
      date: "2027-01-21", retry: true, recorded: false,
    });
    expect(mockSchedule(winter, winter.startOn, [], 51)[0].date).toBe("2027-01-19");
    expect(mockSchedule(winter, winter.startOn, [], 50)[0].date).toBe(winter.startOn);
  });
});
