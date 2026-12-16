import { describe, it, expect } from "vitest";
import { buildStudyCycleCalendar } from "@/domain/study-cycle";
import { intensiveTasks, mockSchedule } from "@/domain/intensive-plan";
import { mockGuidance } from "@/domain/mock-guidance";
import type { FullMockResult } from "@/domain/models";

const today = "2027-01-20";
const calendar = buildStudyCycleCalendar({
  startOn: "2027-01-18", endOn: "2027-02-28", today, intensiveMinutes: 180,
  preferences: { weekdayMinutes: 60, weekendMinutes: 120 },
});
const pass: FullMockResult = {
  cycleId: "one", paper: "B", date: "2027-01-19", fresh: true, strict: true, elapsedMinutes: 130,
  listening: 23, reading: 27, writingPassed: true, translationPassed: true,
};
function tasks(row: Partial<FullMockResult>, budget = 180) {
  return intensiveTasks({ calendar, today, results: [{ ...pass, ...row }], targetScore: 600,
    budget, done: [], reviews: [], readingTask: null, mock: undefined });
}

describe("按有效证据分配练习", () => {
  it.each(["writingPassed", "translationPassed"])("待批 %s 不得改变四项训练顺序、时间或练习内容", key => {
    for (const budget of [15, 25, 45, 60, 120, 180]) {
      expect(tasks({ [key]: false }, budget)).toEqual(tasks({}, budget));
    }
  });

  it.each(["listening", "reading"] as const)("同科 %s 大缺口和临界缺口应该采用不同的练法和时长", skill => {
    const focus = (score: number) => tasks({ [skill]: score }).find(t => t.contentRef?.contentId === skill)!;
    const large = focus(12);
    const near = focus(pass[skill] - 1);
    expect(large.estimatedMinutes).toBeGreaterThan(near.estimatedMinutes);
    expect(large.rationale).toContain("拆段");
    expect(near.rationale).toContain("限时");
    expect(tasks({ [skill]: 12 }).reduce((n,t) => n + t.estimatedMinutes,0)).toBeLessThanOrEqual(180);
  });

  it("两次独立新卷都未过线且没有进步，应明确调整练法，不能推断具体错因", () => {
    const first = { ...pass, date: "2027-01-15", paper: "A", listening: 16 };
    const current = { ...pass, listening: 15 };
    const guide = mockGuidance([first, current], today, 600);
    expect(guide.next).toContain("换练法");
    expect(mockGuidance([{ ...first, fresh: false }, current], today, 600).next).not.toContain("换练法");
    expect(mockGuidance([{ ...first, listening: 12 }, current], today, 600).next).toContain("多答对 3 题");
  });

  it("验收期同科两次明显落后且没有进步，先练专项；有进步、差一题和无效对比都不阻止补测", () => {
    const finals = (previous: number, latest: number, fresh = true) => mockSchedule(calendar, "2027-02-20", [
      { ...pass, paper: "A", date: "2027-02-17", listening: previous, fresh },
      { ...pass, date: "2027-02-20", listening: latest },
    ], 0, 600).filter(s => s.phase === "checkpoint");
    expect(finals(12, 12)).toMatchObject([{ practiceFirst: true, date: null }, { practiceFirst: true, date: null }]);
    for (const slots of [finals(12, 16), finals(22, 22), finals(12, 12, false)]) {
      expect(slots.some(slot => slot.date && slot.retry && !slot.practiceFirst)).toBe(true);
    }
  });

  it("听读同时落后也不会超过当天预算，不生成零分钟任务", () => {
    for (let budget = 5; budget <= 300; budget += 5) {
      const schedule = tasks({ listening: 10, reading: 11 }, budget);
      expect(schedule.every(t => t.estimatedMinutes > 0)).toBe(true);
      expect(schedule.reduce((n, t) => n + t.estimatedMinutes, 0)).toBeLessThanOrEqual(budget);
    }
  });
});
