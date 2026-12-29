import { describe, expect, it, vi } from "vitest";
import { VOCABULARY_SETS } from "@/content/practice-library";
import { createTestDb } from "@/db/client";
import type { TaskContentRef } from "@/domain/models";
import { nextWordInterval, scheduledReviewDeckRef, wordRecallGap } from "@/domain/review-deck";
import { addDays, todayISO } from "@/lib/date";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { ensurePlan, getTodayView, setAvailableMinutes, startExercise } from "@/services/plan";
import { getTaskReviewItems, submitTask } from "@/services/practice";

function setupDeck(ref: (ids: string[]) => TaskContentRef, previousInterval?: number) {
  const repos = createSqliteRepositories(createTestDb());
  completeOnboarding(repos, DEFAULT_ONBOARDING);
  const profileId = repos.learner.getProfile()!.id;
  const date = todayISO();
  const words = previousInterval === undefined ? null : VOCABULARY_SETS[0];
  const items = Array.from({ length: 4 }, (_, index) => repos.review.upsert({
    profileId,
    contentItemId: words ? words.id + ":" + words.entries[index].id : `fixture-review-${index}`,
    contentRef: { contentType: "vocabulary_set", contentId: words?.id ?? "fixture-vocabulary" },
    skill: "reading",
    prompt: words?.entries[index].sentence ?? `测试复习项 ${index}`,
    dueOn: addDays(date, index - 3),
    stability: 0,
    difficulty: 0,
    reps: previousInterval ? 1 : 0,
    lapses: 1,
    lastReviewedOn: previousInterval ? addDays(date, index - 3 - previousInterval) : null,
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

describe("词汇复习以实际填出的原词安排间隔", () => {
  it.each([[0, 2], [1, 2], [2, 4], [4, 14], [14, 30], [30, 30], [9, 2]])(
    "上次计划间隔 %i 天，逾期填对后从今天起算 %i 天", async (previous, next) => {
      const { repos, profileId, task, items, date } = setupDeck(scheduledReviewDeckRef, previous);
      const { id, dueOn } = items[0];
      const request = {
        taskId: task.id, reviewedItemIds: [id], recallWords: [{ id, dueOn, word: "  AtTrIbUtE  " }],
      };
      const result = await submitTask(repos, profileId, request);
      expect(result).toMatchObject({ ok: true, feedback: {
        correctCount: 0, totalCount: 0, summary: expect.stringContaining(addDays(date, next)),
      } });
      const saved = repos.review.listAll(profileId);
      expect(saved.find(item => item.id === id)).toMatchObject({ dueOn: addDays(date, next), lastReviewedOn: date });
      expect(saved.find(item => item.id === items[1].id)).toEqual(items[1]);
      expect(repos.skillProfile.get(profileId)).toBeNull();
      expect(repos.records.listTaskAttempts(profileId, task.id)).toEqual([]);
      const session = repos.records.getSessionForTask(profileId, task.id);
      expect(JSON.stringify(session)).not.toContain("AtTrIbUtE");
      expect((await submitTask(repos, profileId, request)).ok).toBe(false);
      expect(repos.review.listAll(profileId)).toEqual(saved);
    },
  );

  it.each(["", "   ", "attributed", "contribute", "attribute A to B"])("直接核对或填入 %s，次日再练", async word => {
    const { repos, profileId, task, items, date } = setupDeck(scheduledReviewDeckRef, 14);
    const [first, second] = items;
    const result = await submitTask(repos, profileId, {
      taskId: task.id, reviewedItemIds: [first.id, second.id], recallWords: [
        { id: second.id, dueOn: second.dueOn, word: "alleviate" }, { id: first.id, dueOn: first.dueOn, word },
      ],
    });
    expect(result).toMatchObject({ ok: true, feedback: {
      summary: expect.stringContaining("1 项明天到期，1 项在 30 天后到期"),
    } });
    const due = repos.review.listAll(profileId);
    const retry = due.find(item => item.id === first.id)!;
    expect(retry.dueOn).toBe(addDays(date, 1));
    expect(nextWordInterval(retry)).toBe(2);
    expect(due.find(item => item.id === second.id)?.dueOn).toBe(addDays(date, 30));
  });

  it("拒绝重复、未选、过长或到期日已变化的填词，错题和任务均保持原状", async () => {
    const { repos, profileId, task, items } = setupDeck(scheduledReviewDeckRef, 2);
    const { id, dueOn } = items[0];
    const answer = { id, dueOn, word: "attribute" };
    for (const recallWords of [
      [answer, answer], [{ ...answer, id: items[1].id }], [{ ...answer, word: "a".repeat(81) }],
      [{ ...answer, dueOn: addDays(dueOn, 1) }],
    ]) {
      expect((await submitTask(repos, profileId, { taskId: task.id, reviewedItemIds: [id], recallWords })).ok).toBe(false);
    }
    expect(repos.review.listAll(profileId)).toEqual(items);
    expect(repos.records.getSessionForTask(profileId, task.id)).toBeNull();
    expect(repos.plan.getTask(task.id)?.status).toBe("pending");
  });

  it("旧记录不会因勾选次数多而推迟，复习间隔按服务器保存的计划计算", async () => {
    expect(nextWordInterval({ reps: 9, lastReviewedOn: null, dueOn: "2027-01-01" })).toBe(2);
    expect(nextWordInterval({ reps: 0, lastReviewedOn: "2026-12-18", dueOn: "2027-01-01" })).toBe(2);
    expect(wordRecallGap(" ＡＴＴＲＩＢＵＴＥ ", { word: "attribute", nextDays: 4 })).toBe(4);
    const { repos, profileId, task, items, date } = setupDeck(scheduledReviewDeckRef, 2);
    const [{ id, dueOn }] = items;
    const priority = { id, dueOn, word: "attribute", nextDays: 3000 };
    expect((await submitTask(repos, profileId, {
      taskId: task.id, reviewedItemIds: [id, items[1].id], recallWords: [priority],
    })).ok).toBe(true);
    const after = repos.review.listAll(profileId);
    expect(after.find(item => item.id === id)?.dueOn).toBe(addDays(date, 4));
    expect(after.find(item => item.id === items[1].id)?.dueOn).toBe(addDays(date, 1));
  });
});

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

it("填写中的词汇复习在缩短、休息、恢复和加时后仍是同一组，其他到期项不会重复插入", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-18T09:30:00"));
  try {
    const { repos, profileId, date, items, task } = setupDeck(ids => scheduledReviewDeckRef(ids.slice(0, 2)), 1);
    expect(startExercise(repos, "other", task.id)).toBe(false);
    expect(startExercise(repos, profileId, "missing")).toBe(false);
    expect(startExercise(repos, profileId, task.id)).toBe(true);
    expect(startExercise(repos, profileId, task.id)).toBe(true);
    for (const minutes of [5, 0, 90, 180]) {
      expect(setAvailableMinutes(repos, profileId, minutes, date).ok).toBe(true);
      const plan = ensurePlan(repos, profileId, date, { force: true });
      const view = getTodayView(repos, profileId, date);
      const reviews = plan.tasks.filter(row => row.kind === "review");
      expect(reviews).toEqual([expect.objectContaining({ id: task.id, status: "in_progress", estimatedMinutes: 6 })]);
      expect(getTaskReviewItems(repos, profileId, reviews[0], date)).toEqual(items.slice(0, 2));
      expect(view.completedMinutes).toBe(0);
      if (minutes) {
        expect(view.nextTask?.task.id).toBe(task.id);
        expect(view.plannedMinutes).toBeLessThanOrEqual(Math.max(6, minutes));
      } else {
        expect(view.nextTask).toBeNull();
        expect(view.parkedCount).toBe(1);
        expect(startExercise(repos, profileId, task.id)).toBe(false);
        expect((await submitTask(repos, profileId, { taskId: task.id, reviewedItemIds: [items[0].id] })).ok).toBe(false);
      }
    }
    expect((await submitTask(repos, profileId, { taskId: task.id, reviewedItemIds: [items[0].id] })).ok).toBe(true);
    expect(startExercise(repos, profileId, task.id)).toBe(false);
    expect(repos.review.getDueItems(profileId, date).map(item => item.id)).toEqual(items.slice(1).map(item => item.id));
  } finally {
    vi.useRealTimers();
  }
});
