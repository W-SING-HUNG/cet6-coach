import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import { gradeResponse, type TrainableReadingSection } from "@/domain/expert-training";
import { readingRetestIdsOf } from "@/domain/reading-retest";
import { addDays, todayISO } from "@/lib/date";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { getReadingSession, startReadingRun, submitReadingRun } from "@/services/expert-training";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { runImport } from "@/services/paper-import";
import { getPaperDetail } from "@/services/papers";
import { getPlannedReadingReview, getTodayView, setAvailableMinutes } from "@/services/plan";
import { getReadingRetest, listReadingRetests, scheduleReadingRetests, submitReadingRetest } from "@/services/reading-retest";
import { buildFixturePackage, writeFixturePackage } from "../scripts/paper-fixture";

let contentRoot: string;
beforeEach(() => {
  contentRoot = mkdtempSync(join(tmpdir(), "cet6-reading-retest-"));
  vi.stubEnv("CET6_CONTENT_ROOT", contentRoot);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(contentRoot, { recursive: true, force: true });
});

function setup(db: ReturnType<typeof createTestDb>, sectionType: TrainableReadingSection = "reading.careful_reading") {
  const repos = createSqliteRepositories(db);
  const onboarding = completeOnboarding(repos, DEFAULT_ONBOARDING);
  if (!onboarding.ok) throw new Error(onboarding.error);
  const profileId = onboarding.profile.id;
  const fixture = buildFixturePackage();
  writeFixturePackage(contentRoot, "paper-one", fixture);
  expect(runImport(repos).written).toBe(1);
  const paperId = repos.papers.listPapers()[0].id;
  const section = getPaperDetail(repos, paperId)?.content?.sections.find((row) => row.type === sectionType);
  if (!section) throw new Error("测试夹具缺少指定的阅读大题");
  const group = section.groups[0];
  const [question, otherQuestion] = group.questions;
  const correct = gradeResponse(question, null).correctAnswerValue;
  const validChoices = question.kind === "mcq"
    ? question.options.map((choice) => choice.id)
    : question.kind === "matching_statement" ? group.paragraphs!.map((paragraph) => paragraph.label) : group.wordBank!;
  const wrong = validChoices.find((choice) => choice !== correct)!;
  const start = () => {
    const started = startReadingRun(repos, profileId, paperId, section.id);
    if (!started.ok) throw new Error(started.error);
    return started.run.id;
  };
  const submit = (runId: string) => submitReadingRun(repos, profileId, {
    runId,
    responses: [
      { questionId: question.id, value: wrong },
      { questionId: otherQuestion.id, value: gradeResponse(otherQuestion, null).correctAnswerValue },
    ],
    elapsedSeconds: 120,
    changedQuestionIds: [],
  });
  function answerFor(itemId: string, choiceId: string, date: string) {
    const exercise = getReadingRetest(repos, profileId, itemId, date);
    if (exercise.status !== "ready") throw new Error(exercise.message);
    return { itemId, choiceId, attemptKey: exercise.attemptKey };
  }
  return { repos, profileId, paperId, section, question, correct, wrong, start, submit, answerFor };
}

describe("阅读错题的间隔复做", () => {
  it("只排实际错答，提交后反馈，按正确与否间隔调度并结束", () => {
    using db = createTestDb();
    const { repos, profileId, question, correct, wrong, start, submit, answerFor } = setup(db);
    const firstRun = start();
    const today = todayISO();
    expect(submit(firstRun).ok).toBe(true);
    const tomorrow = addDays(today, 1);
    const initial = listReadingRetests(repos, profileId, today);
    expect(initial.due).toEqual([]);
    expect(initial.upcoming).toHaveLength(1);
    const [{ id }] = initial.upcoming;
    expect(initial.upcoming[0]).toMatchObject({ dueOn: tomorrow, label: expect.stringContaining("测试夹具") });
    expect(getReadingRetest(repos, profileId, id, today).status).toBe("unavailable");
    expect(submitReadingRetest(repos, profileId, { itemId: id, choiceId: correct, attemptKey: "" }, today).ok).toBe(false);

    const exercise = getReadingRetest(repos, profileId, id, tomorrow);
    expect(exercise).toMatchObject({ status: "ready", question: { id: question.id }, sourceKind: "test_fixture" });
    if (exercise.status !== "ready") throw new Error(exercise.message);
    expect(exercise.group.questions).toHaveLength(1);
    expect(exercise.question).not.toHaveProperty("answer");
    expect(exercise.group.questions[0]).not.toHaveProperty("explanation");
    expect(submitReadingRetest(repos, profileId, { itemId: id, choiceId: "", attemptKey: exercise.attemptKey }, tomorrow).ok).toBe(false);
    expect(submitReadingRetest(repos, profileId, { itemId: id, choiceId: wrong, attemptKey: exercise.attemptKey }, tomorrow)).toMatchObject({
      ok: true, correct: false, nextDueOn: addDays(today, 2),
    });
    expect(submitReadingRetest(repos, profileId, { itemId: id, choiceId: correct, attemptKey: exercise.attemptKey }, tomorrow).ok).toBe(false);

    const firstCorrectDay = addDays(today, 2);
    const finishDay = addDays(firstCorrectDay, 3);
    expect(submitReadingRetest(repos, profileId, answerFor(id, correct, firstCorrectDay), firstCorrectDay)).toMatchObject({
      ok: true, correct: true, nextDueOn: finishDay,
    });
    const secondRun = start();
    expect(submit(secondRun).ok).toBe(true);
    expect(repos.expert.listEventsForRun(secondRun).every((event) => event.attemptKind === "review_attempt")).toBe(true);
    expect(listReadingRetests(repos, profileId, firstCorrectDay).upcoming).toMatchObject([
      { id, dueOn: finishDay, reps: 1, lapses: 1 },
    ]);
    expect(submitReadingRetest(repos, profileId, answerFor(id, correct, finishDay), finishDay)).toMatchObject({
      ok: true, correct: true, nextDueOn: null,
    });
    expect(listReadingRetests(repos, profileId, finishDay)).toMatchObject({ due: [], upcoming: [], completedCount: 1 });
    expect(repos.expert.listCompletedReadingRuns(profileId, 10)).toHaveLength(2);
    expect(repos.review.listAll(profileId)).toEqual([]);

    const incorrectEvent = repos.expert.listEventsForRun(secondRun).find((event) => event.outcome === "incorrect")!;
    scheduleReadingRetests(repos, profileId, "test_fixture", [incorrectEvent], finishDay);
    expect(listReadingRetests(repos, profileId, finishDay)).toMatchObject({
      upcoming: [{ id, reps: 0, dueOn: addDays(finishDay, 1) }],
      completedCount: 0,
    });
  });

  it("旧页面跨日重发不能代替下一次复做，逾期作答从实际作答日计算间隔", () => {
    using db = createTestDb();
    const { repos, profileId, correct, start, submit, answerFor } = setup(db);
    expect(submit(start()).ok).toBe(true);
    const due = addDays(todayISO(), 1);
    const [{ id }] = listReadingRetests(repos, profileId, due).due;
    const answer = answerFor(id, correct, due);
    const late = addDays(due, 2);
    const nextDue = addDays(late, 3);
    expect(submitReadingRetest(repos, profileId, answer, late)).toMatchObject({
      ok: true, correct: true, nextDueOn: nextDue,
    });
    const before = repos.readingRetests.get(profileId, id);
    expect(submitReadingRetest(repos, profileId, answer, nextDue)).toMatchObject({ ok: false });
    expect(repos.readingRetests.get(profileId, id)).toEqual(before);
    expect(submitReadingRetest(repos, profileId, answerFor(id, correct, nextDue), nextDue))
      .toMatchObject({ ok: true, correct: true, nextDueOn: null });
  });

  it.each([1, 3])("首次复做正确后第 %i 天普通训练又错，不能沿用之前的连续正确", (gap) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 1, 8, 12));
    using db = createTestDb();
    const { repos, profileId, correct, start, submit, answerFor } = setup(db);
    expect(submit(start()).ok).toBe(true);
    const first = addDays(todayISO(), 1);
    const [{ id }] = listReadingRetests(repos, profileId, first).due;
    expect(submitReadingRetest(repos, profileId, answerFor(id, correct, first), first))
      .toMatchObject({ ok: true, nextDueOn: addDays(first, 3) });

    vi.setSystemTime(new Date(2027, 1, 9 + gap, 12));
    const day = todayISO();
    const existingAnswer = gap === 3 ? answerFor(id, correct, day) : null;
    expect(submit(start()).ok).toBe(true);
    const due = gap === 3 ? day : addDays(day, 1);
    expect(repos.readingRetests.list(profileId)).toMatchObject([
      { id, correctStreak: 0, lastReviewedOn: first, dueOn: due },
    ]);
    if (existingAnswer) {
      expect(submitReadingRetest(repos, profileId, existingAnswer, due)).toMatchObject({ ok: false });
    }
    expect(submitReadingRetest(repos, profileId, answerFor(id, correct, due), due))
      .toMatchObject({ ok: true, correct: true, nextDueOn: addDays(due, 3) });
    expect(listReadingRetests(repos, profileId, due)).toMatchObject({
      completedCount: 0, upcoming: [{ id, reps: 1 }],
    });
  });

  it.each(["reading.matching", "reading.banked_cloze"] as const)("复做复用 %s 的真实选项和判分", (sectionType) => {
    using db = createTestDb();
    const { repos, profileId, correct, start, submit, answerFor } = setup(db, sectionType);
    expect(submit(start()).ok).toBe(true);
    const tomorrow = addDays(todayISO(), 1);
    const [{ id }] = listReadingRetests(repos, profileId, tomorrow).due;
    expect(submitReadingRetest(repos, profileId, answerFor(id, correct, tomorrow), tomorrow)).toMatchObject({
      ok: true, correct: true,
    });
  });

  it("试卷被保留或换版本时暂停复做，且不会改写原安排", () => {
    using db = createTestDb();
    const { repos, profileId, paperId, correct, start, submit, answerFor } = setup(db);
    expect(submit(start()).ok).toBe(true);
    const dueOn = addDays(todayISO(), 1);
    const [{ id }] = listReadingRetests(repos, profileId, dueOn).due;
    expect(getReadingRetest(repos, "another-profile", id, dueOn).status).toBe("unavailable");
    const answer = answerFor(id, correct, dueOn);
    repos.papers.setPool(paperId, "mock_reserve");
    expect(listReadingRetests(repos, profileId, dueOn)).toMatchObject({ due: [], blocked: [{ id, dueOn }] });
    expect(submitReadingRetest(repos, profileId, answer, dueOn).ok).toBe(false);
    repos.papers.setPool(paperId, "training");
    expect(listReadingRetests(repos, profileId, dueOn).due).toHaveLength(1);
    db.prepare("UPDATE exam_paper SET content_version = content_version + 1 WHERE id = ?").run(paperId);
    expect(getReadingRetest(repos, profileId, id, dueOn).status).toBe("unavailable");
    expect(listReadingRetests(repos, profileId, dueOn)).toMatchObject({ due: [], blocked: [{ id, dueOn }] });
  });

  it("复做队列写入失败时回滚阅读交卷，恢复后可重试", () => {
    using db = createTestDb();
    const { repos, profileId, start, submit } = setup(db);
    const runId = start();
    db.exec(`CREATE TRIGGER fail_retest BEFORE INSERT ON reading_retest
             BEGIN SELECT RAISE(ABORT, 'injected retest failure'); END`);
    expect(() => submit(runId)).toThrow("injected retest failure");
    expect(getReadingSession(repos, profileId, runId)?.run.status).toBe("in_progress");
    expect(repos.expert.listEventsForRun(runId)).toEqual([]);
    db.exec("DROP TRIGGER fail_retest");
    expect(submit(runId).ok).toBe(true);
    expect(listReadingRetests(repos, profileId, todayISO()).upcoming).toHaveLength(1);
  });

  it("春节和周日休息，复工先按当日预算安排错题，同时留出真题练习", () => {
    using db = createTestDb();
    const { repos, profileId, paperId, section, answerFor } = setup(db);
    const group = section.groups[0];
    const questions = group.questions.slice(0, 3);
    const choicesByQuestion = new Map(questions.map((question) => [question.id, gradeResponse(question, null).correctAnswerValue]));
    scheduleReadingRetests(repos, profileId, "test_fixture", questions.map((question) => ({
      paperId,
      contentVersion: repos.papers.getPaper(paperId)!.contentVersion,
      sectionId: section.id,
      groupId: group.id,
      questionId: question.id,
      questionNumber: question.number,
      outcome: "incorrect",
    })), "2027-02-05");

    for (const [date, reason] of [["2027-02-06", "lunar-new-year"], ["2027-02-07", "weekly-rest"]] as const) {
      expect(getTodayView(repos, profileId, date)).toMatchObject({
        restReason: reason, availableMinutes: 0, plannedMinutes: 0, nextTask: null,
      });
      expect(listReadingRetests(repos, profileId, date).due).toHaveLength(3);
    }
    expect(setAvailableMinutes(repos, profileId, 20, "2027-02-06").ok).toBe(false);

    const resumed = "2027-02-08";
    expect(setAvailableMinutes(repos, profileId, 20, resumed).ok).toBe(true);
    const view = getTodayView(repos, profileId, resumed);
    expect(view).toMatchObject({ availableMinutes: 20, restReason: null, examCountdownActive: false });
    expect(view.plannedMinutes).toBeLessThanOrEqual(20);
    expect(view.tasks.some((item) => item.isRealPaperReading && item.contentReady)).toBe(true);
    const task = view.nextTask!.task;
    const assigned = readingRetestIdsOf(task.contentRef);
    expect(assigned).toHaveLength(2);
    expect(getPlannedReadingReview(repos, profileId, task.id, resumed)).toMatchObject({ answered: 0, total: 2 });
    expect(getPlannedReadingReview(repos, "someone-else", task.id, resumed)).toBeNull();

    for (const [index, itemId] of assigned.entries()) {
      const questionId = repos.readingRetests.get(profileId, itemId)!.questionId;
      const choiceId = choicesByQuestion.get(questionId)!;
      expect(submitReadingRetest(repos, profileId, answerFor(itemId, choiceId, resumed), resumed)).toMatchObject({ ok: true, correct: true });
      expect(getPlannedReadingReview(repos, profileId, task.id, resumed)).toMatchObject({ answered: index + 1 });
      expect(repos.plan.getTask(task.id)?.status).toBe(index === 0 ? "pending" : "completed");
    }
    expect(listReadingRetests(repos, profileId, resumed).due).toHaveLength(1);
    expect(setAvailableMinutes(repos, profileId, 20, resumed).ok).toBe(true);
    expect(getTodayView(repos, profileId, resumed).tasks
      .filter((item) => item.task.contentRef?.contentType === "reading_retest").map((item) => item.task.status))
      .toEqual(["completed"]);
    expect(setAvailableMinutes(repos, profileId, 0, resumed).ok).toBe(true);
    expect(getTodayView(repos, profileId, resumed)).toMatchObject({ restReason: "no-time", completedCount: 1, nextTask: null });
    expect(repos.plan.getPlan(profileId, resumed)?.todayMinutesOverride).toBe(0);
    expect(getTodayView(repos, profileId, "2027-02-09").availableMinutes).toBe(60);
    expect(setAvailableMinutes(repos, profileId, null, resumed).ok).toBe(true);
    expect(getTodayView(repos, profileId, resumed)).toMatchObject({ availableMinutes: 60, completedCount: 1, restReason: null });
    expect(repos.plan.getPlan(profileId, resumed)?.todayMinutesOverride).toBeNull();
  });
});
