import { expect, it } from "vitest";
import { reviewOutlook } from "@/domain/review-outlook";

const today = "2026-12-29";
const empty = { notes: [], reading: { due: [], upcoming: [] }, exercises: [], lessons: [] };
const item = (dueOn: string) => ({ dueOn });

it("合并四种来源，过期内容归到今天，每项只出现一次", () => {
  const schedule = reviewOutlook(today, {
    notes: [{ dueOn: today, complete: false }],
    reading: { due: [item("2026-12-27")], upcoming: [item("2027-01-02")] },
    exercises: [item(today), item("2026-12-30")],
    lessons: [{ phase: "due", state: item("2026-12-28") }, { phase: "waiting", state: item("2027-01-02") }],
  });
  expect(schedule.overdue).toBe(2);
  expect(schedule.nextDate).toBe("2026-12-30");
  expect(schedule.days[0]).toMatchObject({ notes: 1, reading: 1, lessons: 1, exercises: 1, total: 4 });
  expect(schedule.days[4]).toMatchObject({ reading: 1, lessons: 1, total: 2 });
  expect(schedule.days.map(d => d.total)).toEqual([4, 1, 0, 0, 2, 0, 0]);
});

it("阅读为空也能看到明天的专项练习", () => {
  const result = reviewOutlook(today, { ...empty, exercises: [item("2026-12-30")] });
  expect(result.days[1].exercises).toBe(1);
  expect(result.nextDate).toBe("2026-12-30");
  expect(result.days[0].total).toBe(0);
});

it("只计已安排的复习，排除存档、完成的笔记、未答完的首轮和自由换题", () => {
  const result = reviewOutlook(today, { ...empty,
    notes: [
      { dueOn: null, complete: true }, { dueOn: today, journal: true, complete: false },
      { dueOn: null, complete: false },
    ],
    lessons: [{ phase: "open", state: item(today) }, { phase: "new" }, { phase: "passed" }],
  });
  expect(result).toEqual(reviewOutlook(today, empty));
});

it("七天以外只提示最近的日期，不提前算进本周", () => {
  const result = reviewOutlook(today, { ...empty, exercises: [item("2027-01-06"), item("2027-01-05")] });
  expect(result.nextDate).toBe("2027-01-05");
  expect(result.days.at(-1)?.date).toBe("2027-01-04");
  expect(result.days.every(d => d.total === 0)).toBe(true);
});

it("跨闰日时当天与明天互不混淆", () => {
  const result = reviewOutlook("2028-02-28", { ...empty, exercises: [item("2028-02-29"), item("2028-03-01")] });
  expect(result.days.map(d => d.exercises)).toEqual([0, 1, 1, 0, 0, 0, 0]);
});
