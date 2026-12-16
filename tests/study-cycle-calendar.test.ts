import { describe, expect, it } from "vitest";
import { buildStudyCycleCalendar, examGapLabel, getStudyCycleEndDate, shortenCyclePhases } from "@/domain/study-cycle";
import { addDays, diffDays } from "@/lib/date";

const winter = {
  startOn: "2027-01-18",
  endOn: "2027-02-14",
  today: "2027-01-18",
  preferences: { weekdayMinutes: 60, weekendMinutes: 120 },
};

describe("学习周期的截止日", () => {
  it("只在确认考期后显示剩余的完整自然日，排除考试当天和本轮截止日", () => {
    expect(examGapLabel(winter.endOn, null)).toBeNull();
    expect(examGapLabel(winter.endOn, "2027-02-15")).toContain("考前一天");
    expect(examGapLabel(winter.endOn, "2027-02-17")).toContain("还剩 2 个完整自然日");
  });

  it("从指定日期算 28 个自然日，确认考试时最多排到考前一天", () => {
    expect(getStudyCycleEndDate(winter.startOn)).toBe(winter.endOn);
    expect(getStudyCycleEndDate(winter.startOn, null)).toBe(winter.endOn);
    expect(getStudyCycleEndDate(winter.startOn, "2027-06-01")).toBe(winter.endOn);
    expect(getStudyCycleEndDate(winter.startOn, "2027-02-15")).toBe(winter.endOn);
    expect(getStudyCycleEndDate(winter.startOn, "2027-02-06")).toBe("2027-02-05");
    expect(getStudyCycleEndDate(winter.startOn, "2027-01-19")).toBe(winter.startOn);
    expect(getStudyCycleEndDate(winter.startOn, winter.startOn)).toBeNull();
    expect(getStudyCycleEndDate(winter.startOn, "2027-01-17")).toBeNull();
  });

  it("跨年、闰日及夏令时切换均按日历日计算", () => {
    expect(getStudyCycleEndDate("2027-12-26")).toBe("2028-01-22");
    expect(getStudyCycleEndDate("2028-02-15")).toBe("2028-03-13");
    expect(getStudyCycleEndDate("2028-02-29", "2028-03-01")).toBe("2028-02-29");
    expect(getStudyCycleEndDate("2027-03-07")).toBe("2027-04-03");
  });

  it("显式日期须真实有效，日历跨度必须在 1–28 天内", () => {
    for (const date of ["", "2027-02-29", "2027-2-01", "2027-01-31T00:00:00Z"]) {
      expect(getStudyCycleEndDate(date)).toBeNull();
      expect(getStudyCycleEndDate(winter.startOn, date)).toBeNull();
      expect(() => buildStudyCycleCalendar({ ...winter, today: date })).toThrow(RangeError);
      expect(() => buildStudyCycleCalendar({ ...winter, startOn: date })).toThrow(RangeError);
      expect(() => buildStudyCycleCalendar({ ...winter, endOn: date })).toThrow(RangeError);
    }
    expect(() => buildStudyCycleCalendar({ ...winter, endOn: "2027-01-17" })).toThrow(RangeError);
    expect(() => buildStudyCycleCalendar({ ...winter, endOn: "2027-02-15" })).toThrow(RangeError);
  });
});

describe("阶段、复测与休息日", () => {
  it("缩短任意天数，已学习的日期仍属于原来的阶段，不会变成事后复测", () => {
    const expected = ["baseline", "targeted", "transfer", "checkpoint"];
    for (let length = 1; length <= 28; length++) {
      const endOn = addDays(winter.startOn, length - 1);
      for (let frozen = 0; frozen <= length; frozen++) {
        const lengths = shortenCyclePhases(winter, endOn, addDays(winter.startOn, frozen));
        const byDay = lengths.flatMap((count, index) => Array(count).fill(expected[index]));
        expect(byDay).toHaveLength(length);
        for (let day = 0; day < frozen; day++) expect(byDay[day]).toBe(expected[Math.floor(day / 7)]);
        if (frozen < length) expect(byDay.at(-1)).toBe("checkpoint");
      }
    }
    expect(() => buildStudyCycleCalendar({ ...winter, phaseLengths: [7, 7, 7, 6] })).toThrow(/阶段天数/);
  });

  it("每种考前长度都有连续阶段，最后一段留给复测", () => {
    for (let duration = 1; duration <= 28; duration++) {
      const endOn = addDays(winter.startOn, duration - 1);
      const cycle = buildStudyCycleCalendar({ ...winter, endOn, today: endOn });
      expect(cycle.shortened).toBe(duration < 28);
      expect(cycle.days).toHaveLength(duration);
      expect(cycle.phases.map((phase) => phase.kind)).toEqual(
        duration < 7 ? ["checkpoint"] : ["baseline", "targeted", "transfer", "checkpoint"],
      );
      expect(cycle.currentPhase).toBe(cycle.phases.at(-1));
      let cursor = winter.startOn;
      for (const [index, phase] of cycle.phases.entries()) {
        expect(phase.number).toBe(index + 1);
        expect(phase.startOn).toBe(cursor);
        expect(diffDays(phase.startOn, phase.endOn)).toBeGreaterThanOrEqual(0);
        cursor = addDays(phase.endOn, 1);
      }
      expect(cursor).toBe(addDays(endOn, 1));
    }
  });

  it("四周有固定的摸底和复测窗口，周日和春节初一的时间留空", () => {
    const cycle = buildStudyCycleCalendar(winter);
    expect(cycle.phases.map(({ startOn, endOn, scheduledMinutes }) => [startOn, endOn, scheduledMinutes]))
      .toEqual([
        ["2027-01-18", "2027-01-24", 420],
        ["2027-01-25", "2027-01-31", 420],
        ["2027-02-01", "2027-02-07", 300],
        ["2027-02-08", "2027-02-14", 420],
      ]);
    expect(cycle.totalScheduledMinutes).toBe(26 * 60);
    expect(cycle.totalAvailableMinutes).toBe(26 * 60);
    expect(cycle.days.filter((day) => day.restReason === "weekly-rest")).toHaveLength(4);
    expect(cycle.days.filter((day) => day.temporaryRest)).toHaveLength(0);
  });

  it("临时缩短时间或休息会改变可用量，复测日和截止日保持固定", () => {
    const overrides = new Map([
      ["2027-01-18", 0], ["2027-02-02", 20], ["2027-02-06", 90], ["2027-02-07", 10],
    ]);
    const cycle = buildStudyCycleCalendar({
      ...winter, today: "2027-02-02", overrides,
      preferences: { ...winter.preferences, restDates: ["2027-02-03"] },
    });
    expect(cycle.currentPhase).toMatchObject({
      kind: "transfer", scheduledMinutes: 240, availableMinutes: 210, remainingMinutes: 150,
    });
    expect(cycle.totalScheduledMinutes).toBe(1500);
    expect(cycle.totalAvailableMinutes).toBe(1410);
    expect(cycle.remainingMinutes).toBe(570);
    expect(cycle.days.filter((day) => day.temporaryRest).map((day) => day.date)).toEqual(["2027-01-18"]);
    expect(cycle.days.find((day) => day.date === "2027-02-06"))
      .toMatchObject({ restReason: "lunar-new-year", availableMinutes: 0 });
    expect(cycle.days.find((day) => day.date === "2027-02-07"))
      .toMatchObject({ restReason: null, availableMinutes: 10 });
    expect(cycle.phases.at(-1)).toMatchObject({ startOn: "2027-02-08", endOn: winter.endOn });
  });

  it("整周缺席后按日历推进，到期后不自动开启下一轮", () => {
    const overrides = new Map(Array.from({ length: 7 }, (_, index) =>
      [addDays(winter.startOn, index), 0] as const));
    const calendar = (today: string) => buildStudyCycleCalendar({ ...winter, today, overrides });
    expect(calendar("2027-01-17")).toMatchObject({ state: "upcoming", currentPhase: null, daysLeft: 28 });
    expect(calendar("2027-01-25")).toMatchObject({
      state: "active", currentPhase: { kind: "targeted" }, daysLeft: 21, remainingMinutes: 1140,
    });
    expect(calendar(winter.endOn)).toMatchObject({
      state: "active", currentPhase: { kind: "checkpoint" }, daysLeft: 1, remainingMinutes: 0,
    });
    expect(calendar("2027-03-20")).toMatchObject({
      state: "ended", currentPhase: null, daysLeft: 0, remainingMinutes: 0, endOn: winter.endOn,
    });
  });
});
