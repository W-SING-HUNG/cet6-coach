import { describe, expect, it } from "vitest";
import { createTestDb } from "@/db/client";
import type { PlanRepository } from "@/repositories/ports";
import { createSqliteRepositories } from "@/repositories/sqlite";

type Input = Parameters<PlanRepository["savePlan"]>[1];
const date = "2027-01-18";
const finished = date + "T12:00:00.000Z";

function setup(db: ReturnType<typeof createTestDb>) {
  const repos = createSqliteRepositories(db);
  for (const id of ["one", "two"]) {
    repos.learner.saveProfile(id, {
      displayName: id, preferences: { weekdayMinutes: 60, weekendMinutes: 60 },
      examName: "CET-6", examDate: "2027-06-01", targetScore: 500,
    });
  }
  return repos;
}

function input(...ids: string[]): Input {
  return {
    date, availableMinutes: 60, plannedForMinutes: ids.length * 15,
    generatedBy: "deterministic_planner", notes: [], warnings: [],
    tasks: ids.map((id, order) => ({
      id, order, kind: "guided_drill", skill: "listening", priority: "core",
      title: id, rationale: "先听后复述", estimatedMinutes: 15, status: "pending",
      contentRef: { contentType: "guided_drill", contentId: "listening" },
    })),
  };
}

describe("日计划重排的任务归属与完成记录", () => {
  it("重排漏传的已完成任务按原序保留在末尾，仍能找到原先的训练记录", () => {
    using db = createTestDb();
    const { plan, records } = setup(db);
    plan.savePlan("one", input("done", "remove", "also-done"));
    plan.completeTask("done", finished);
    plan.completeTask("also-done", finished);
    const session = records.saveSession({
      taskId: "done", profileId: "one", kind: "guided_drill", skill: "listening",
      startedAt: finished, finishedAt: finished, durationMinutes: 20, totalCount: 0,
      correctCount: 0, score: 0, feedbackSummary: "复盘",
    });
    const result = plan.savePlan("one", input("new"));
    expect(result.tasks.map((task) => [task.id, task.order])).toEqual([["new", 0], ["done", 1], ["also-done", 2]]);
    expect(plan.getTask("remove")).toBeNull();
    const rest = plan.savePlan("one", { ...input(), availableMinutes: 0 });
    expect(rest.tasks.map((task) => [task.id, task.status, task.completedAt])).toEqual([
      ["done", "completed", finished], ["also-done", "completed", finished],
    ]);
    expect(records.getSessionForTask("one", "done")).toEqual(session);
  });

  it("即使旧页面按完成前的任务重排，也只能移动已完成任务的位置", () => {
    using db = createTestDb();
    const { plan } = setup(db);
    plan.savePlan("one", input("done", "continue"));
    plan.completeTask("done", finished, {
      title: "实际完成的阅读训练", estimatedMinutes: 25,
      contentRef: { contentType: "reading_target", contentId: "paper::section" },
    });
    const done = plan.getTask("done")!;
    plan.updateTaskStatus("continue", "in_progress", null);
    const updated = plan.savePlan("one", input("continue", "done"));
    expect(updated.tasks[0]).toMatchObject({ id: "continue", status: "in_progress", order: 0 });
    expect(updated.tasks[1]).toEqual({ ...done, order: 1 });
  });

  it("其他日期或其他人的任务号不能占用，冲突会回滚计划和之前写入的任务", () => {
    using db = createTestDb();
    const { plan } = setup(db);
    const otherDate = "2027-01-19";
    const tomorrow = plan.savePlan("one", { ...input("tomorrow"), date: otherDate });
    const other = plan.savePlan("two", input("another"));
    const original = plan.savePlan("one", input("old"));
    for (const id of ["tomorrow", "another"]) {
      const request = input("new", id);
      request.tasks[1].title = "错误覆盖";
      expect(() => plan.savePlan("one", request)).toThrow();
      expect(plan.getPlan("one", date)).toEqual(original);
      expect(plan.getTask("new")).toBeNull();
    }
    expect(plan.getPlan("two", date)).toEqual(other);
    expect(plan.getPlan("one", otherDate)).toEqual(tomorrow);
    expect(() => plan.savePlan("two", { ...input("tomorrow"), date: otherDate })).toThrow();
    expect(plan.getPlan("two", otherDate)).toBeNull();
  });

  it("重复或空白任务号不应悄悄合并任务，允许首次写入历史已完成任务", () => {
    using db = createTestDb();
    const { plan } = setup(db);
    const legacy = input("legacy");
    legacy.tasks[0].status = "completed";
    const saved = plan.savePlan("one", legacy);
    expect(saved.tasks[0].status).toBe("completed");
    for (const request of [input("legacy", "legacy"), input("new", "new"), input(" ")]) {
      expect(() => plan.savePlan("one", request)).toThrow();
      expect(plan.getPlan("one", date)).toEqual(saved);
    }
  });
});
