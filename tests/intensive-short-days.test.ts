import { describe, expect, it } from "vitest";
import { intensiveTasks } from "@/domain/intensive-plan";
import type { FullMockResult, StudyTask } from "@/domain/models";
import type { PlannedTask } from "@/domain/planner";
import { buildStudyCycleCalendar } from "@/domain/study-cycle";

const startOn = "2027-01-18";
const winter = {
  startOn, endOn: "2027-02-28", preferences: { weekdayMinutes: 60, weekendMinutes: 120 }, intensiveMinutes: 180,
};
const baseline: FullMockResult = {
  cycleId: "cycle", date: startOn, paper: "测试卷", listening: 10, reading: 25, fresh: true, strict: true,
  writingPassed: true, translationPassed: true, elapsedMinutes: 130,
};
const dates = buildStudyCycleCalendar({ ...winter, today: startOn }).days
  .filter((day) => day.date > startOn && day.availableMinutes > 0).slice(0, 9).map((day) => day.date);

function schedule(today: string, minutes: number, opts: {
  result?: FullMockResult; done?: StudyTask[]; reviews?: PlannedTask[]; readingTask?: PlannedTask; recallDue?: boolean;
} = {}) {
  const calendar = buildStudyCycleCalendar({
    ...winter, today, overrides: new Map(dates.map((date) => [date, minutes])),
  });
  const done = opts.done ?? [];
  const budget = minutes - total(done);
  const tasks = intensiveTasks({
    calendar, today, results: [opts.result ?? baseline], budget, done, mock: undefined,
    reviews: opts.reviews ?? [], readingTask: opts.readingTask ?? null, recallDue: opts.recallDue,
  });
  expect(total(tasks)).toBeLessThanOrEqual(budget);
  expect(tasks.every((task) => task.estimatedMinutes >= 5)).toBe(true);
  return tasks;
}

function total(tasks: PlannedTask[]) {
  return tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0);
}

function ids(tasks: PlannedTask[]) {
  return tasks.map((task) => task.contentRef?.contentId);
}

describe("寒假强化按当天可用时间分配专项", () => {
  it("摸底听力弱，三小时临时改一小时后，连续九个学习日仍练听读、轮换写译并订正", () => {
    const outputs = dates.map((today) => {
      const tasks = schedule(today, 60);
      expect(ids(tasks)[0]).toBe("listening");
      expect(ids(tasks)).toEqual(expect.arrayContaining(["reading", "correction"]));
      expect(tasks[0].estimatedMinutes).toBeLessThanOrEqual(30);
      expect(total(tasks)).toBe(60);
      return ids(tasks).find((id) => id === "writing" || id === "translation");
    });
    expect(outputs).toEqual(dates.map((_, index) => index % 2 ? "translation" : "writing"));
  });

  it.each([10, 20, 30, 45, 60])("每天仅 %i 分钟，四项都能轮到，写作弱也不挤掉翻译", (minutes) => {
    const result = { ...baseline, listening: 25, writingPassed: false, reviewFailed: true as const };
    const skills = dates.flatMap((today) => ids(schedule(today, minutes, { result })));
    expect(skills).toEqual(expect.arrayContaining(["listening", "reading", "writing", "translation"]));
    if (minutes >= 20) expect(skills.filter((id) => id === "writing")).toHaveLength(dates.length);
  });

  it("完成听力后缩短总时间，保留阅读和输出机会，不重复已做过的听力", () => {
    const today = dates[0];
    const first = schedule(today, 60)[0];
    const done: StudyTask = { ...first, id: "one", planId: "day", completedAt: null, status: "completed", order: 0 };
    const remaining = schedule(today, first.estimatedMinutes + 25, { done: [done] });
    expect(ids(remaining)).toEqual(expect.arrayContaining(["reading", "writing"]));
    expect(ids(remaining)).not.toContain("listening");
  });

  it("优先安排到期复习，有足够时间时使用完整的已导入阅读组", () => {
    const review: PlannedTask = {
      kind: "review", skill: "reading", title: "到期复习", estimatedMinutes: 10, priority: "core",
      contentRef: null, rationale: "复做错题",
    };
    const readingTask: PlannedTask = {
      kind: "reading_comprehension", skill: "reading", title: "阅读组", estimatedMinutes: 10, priority: "core",
      contentRef: { contentType: "reading_target", contentId: "test-target" }, rationale: "独立阅读",
    };
    const tasks = schedule(dates[0], 60, { reviews: [review], readingTask });
    expect(tasks[0]).toEqual(review);
    expect(tasks).toContainEqual(readingTask);
    expect(ids(tasks)).toContain("writing");
    const both = schedule(dates[0], 60, { reviews: [review], readingTask, recallDue: true });
    expect(both).toEqual(expect.arrayContaining([review, readingTask]));
    expect(ids(both)).toEqual(expect.arrayContaining(["recall", "listening", "writing", "correction"]));
  });

  it("仅有几分钟保留一项可独立完成的微练习，不把时间再切碎", () => {
    for (let minutes = 0; minutes < 20; minutes++) {
      const tasks = schedule(dates[0], minutes);
      expect(tasks).toHaveLength(minutes < 5 ? 0 : 1);
      if (minutes >= 5) expect(tasks[0].estimatedMinutes).toBe(minutes);
    }
  });

  it("普通三小时学习日仍先回忆，并为弱项多留时间", () => {
    const tasks = schedule(dates[0], 180);
    expect(ids(tasks)[0]).toBe("recall");
    expect(tasks.find((task) => task.contentRef?.contentId === "listening")?.estimatedMinutes).toBe(65);
    expect(total(tasks)).toBe(180);
  });
});
