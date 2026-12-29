import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TRANSLATION_PROMPTS, VOCABULARY_SETS, WRITING_PROMPTS } from "@/content/practice-library";
import { createTestDb } from "@/db/client";
import { addDays } from "@/lib/date";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { ensurePlan, getTodayView, setAvailableMinutes, startExercise } from "@/services/plan";

const date = "2027-01-18";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(date + "T09:00:00"));
});
afterEach(() => vi.useRealTimers());

it.each([
  { kind: "vocabulary_recall", skill: "reading", content: VOCABULARY_SETS[0] },
  { kind: "translation_drill", skill: "translation", content: TRANSLATION_PROMPTS[0] },
  { kind: "writing_drill", skill: "writing", content: WRITING_PROMPTS[0] },
] as const)("$kind 在临时休息、重排和再次加时后保留原题，不从补做和题库重复排入", ({ kind, skill, content }) => {
  using db = createTestDb();
  const repos = createSqliteRepositories(db);
  const onboarding = completeOnboarding(repos, DEFAULT_ONBOARDING);
  if (!onboarding.ok) throw new Error(onboarding.error);
  const id = onboarding.profile.id;
  const makePlan = (date: string) => repos.plan.savePlan(id, {
    date, availableMinutes: 120, plannedForMinutes: content.estimatedMinutes, generatedBy: "deterministic_planner",
    notes: [], warnings: [], tasks: [{
      kind, skill, priority: "core", status: "pending", title: "原题", rationale: "分次完成", order: 0,
      estimatedMinutes: content.estimatedMinutes,
      contentRef: { contentType: content.type, contentId: content.id },
    }],
  }).tasks[0];
  const earlier = makePlan(addDays(date, -1));
  const active = makePlan(date);
  expect(startExercise(repos, id, earlier.id)).toBe(false);
  expect(startExercise(repos, id, active.id)).toBe(true);
  for (const minutes of [5, 0, 60, 180, 120]) {
    expect(setAvailableMinutes(repos, id, minutes, date).ok).toBe(true);
    const updated = ensurePlan(repos, id, date, { force: true });
    const rows = updated.tasks.filter(task => task.contentRef?.contentId === content.id);
    expect(rows).toEqual([expect.objectContaining({ id: active.id, status: "in_progress" })]);
    const view = getTodayView(repos, id, date);
    expect(view.completedMinutes).toBe(0);
    expect(view.parkedCount).toBe(minutes ? 0 : 1);
    expect(view.nextTask?.task.id).toBe(minutes ? active.id : undefined);
    expect(view.plannedMinutes).toBeLessThanOrEqual(minutes ? Math.max(minutes, active.estimatedMinutes) : 0);
    expect(repos.records.getSessionForTask(id, active.id)).toBeNull();
  }
});
