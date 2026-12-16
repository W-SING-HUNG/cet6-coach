import { describe, expect, it } from "vitest";
import { createTestDb } from "@/db/client";
import type { TaskContentRef } from "@/domain/models";
import { scheduledReviewDeckRef } from "@/domain/review-deck";
import { addDays, todayISO } from "@/lib/date";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { getTaskReviewItems, submitTask } from "@/services/practice";

function setupDeck(ref: (ids: string[]) => TaskContentRef) {
  const repos = createSqliteRepositories(createTestDb());
  completeOnboarding(repos, DEFAULT_ONBOARDING);
  const profileId = repos.learner.getProfile()!.id;
  const date = todayISO();
  const items = Array.from({ length: 4 }, (_, index) => repos.review.upsert({
    profileId,
    contentItemId: `fixture-review-${index}`,
    contentRef: { contentType: "vocabulary_set", contentId: "fixture-vocabulary" },
    skill: "reading",
    prompt: `测试复习项 ${index}`,
    dueOn: addDays(date, index - 3),
    stability: 0,
    difficulty: 0,
    reps: 0,
    lapses: 1,
    lastReviewedOn: null,
  }));
  const [task] = repos.plan.savePlan(profileId, {
    date,
    availableMinutes: 6,
    plannedForMinutes: 6,
    generatedBy: "deterministic_planner",
    notes: [],
    warnings: [],
    tasks: [{
      kind: "review",
      skill: "reading",
      priority: "core",
      title: "复习",
      rationale: "证实复习只对安排的项目生效。",
      estimatedMinutes: 6,
      contentRef: ref(items.map((item) => item.id)),
      status: "pending",
      order: 0,
    }],
  }).tasks;
  return { repos, profileId, date, items, task };
}

describe("计划中的旧复习清单", () => {
  it("按计划显示项目，提交超出本次清单的项目时不改写记录", async () => {
    const { repos, profileId, date, items, task } = setupDeck((ids) => scheduledReviewDeckRef([ids[2], ids[1]]));
    expect(getTaskReviewItems(repos, profileId, task, date).map((item) => item.id)).toEqual([items[2].id, items[1].id]);

    const rejected = await submitTask(repos, profileId, { taskId: task.id, reviewedItemIds: [items[1].id, items[0].id] });
    expect(rejected.ok).toBe(false);
    expect(repos.plan.getTask(task.id)?.status).toBe("pending");
    expect(repos.review.getDueItems(profileId, date)).toHaveLength(4);

    const saved = await submitTask(repos, profileId, { taskId: task.id, reviewedItemIds: [items[2].id, items[2].id] });
    expect(saved).toMatchObject({ ok: true, feedback: { summary: "本次记录 1 / 2 项。其余 1 项保留在复习队列。" } });
    expect(repos.plan.getTask(task.id)?.status).toBe("completed");
    expect(repos.review.listAll(profileId)).toHaveLength(4);
    expect(repos.review.getDueItems(profileId, date).map((item) => item.id)).toEqual([items[0].id, items[1].id, items[3].id]);
    expect(repos.review.listAll(profileId).find((item) => item.id === items[2].id)).toMatchObject({ reps: 1, dueOn: addDays(date, 1) });
    expect(repos.skillProfile.get(profileId)).toBeNull();
  });

  it("旧日期引用也按任务分钟数限制，损坏的新引用不会装入整个队列", () => {
    const { repos, profileId, date, items, task } = setupDeck(() => ({ contentType: "review_deck", contentId: "due-legacy" }));
    expect(getTaskReviewItems(repos, profileId, task, date).map((item) => item.id)).toEqual([items[0].id, items[1].id]);
    const corrupt = { ...task, contentRef: { contentType: "review_deck", contentId: "items:broken" } as const };
    expect(getTaskReviewItems(repos, profileId, corrupt, date)).toEqual([]);
  });
});
