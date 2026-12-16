import { gradeResponse, responseKindOf, type AnswerOutcome } from "@/domain/expert-training";
import { isPaperStartableForPractice, type PaperSourceKind, type PaperVerificationStatus } from "@/domain/paper";
import { readingRetestIdsOf } from "@/domain/reading-retest";
import type { ISODate } from "@/domain/types";
import { addDays, nowISO } from "@/lib/date";
import type { ExamPaperRecord, ReadingRetestQuestionRef, ReadingRetestRecord, Repositories } from "@/repositories/ports";
import { getPaperDetail } from "./papers";
import {
  formatPaperTitle, toQuestionView, toTrainingGroupView, type TrainingGroupView, type TrainingQuestionView,
} from "./reading-training-view";

const INITIAL_DELAY_DAYS = 1;
const CORRECT_DELAY_DAYS = 3;
const REQUIRED_CORRECT_RETESTS = 2;

function supportsReadingRetest(sourceKind: PaperSourceKind) {
  return sourceKind === "real_past_paper" || sourceKind === "test_fixture";
}

/** 普通交卷再答错也要中断连续正确。次日复做，已有更早的安排不往后推。 */
export function scheduleReadingRetests(
  repos: Repositories,
  profileId: string,
  sourceKind: PaperSourceKind,
  events: ReadonlyArray<ReadingRetestQuestionRef & { outcome: AnswerOutcome }>,
  today: ISODate,
): void {
  if (!supportsReadingRetest(sourceKind)) return;
  const dueOn = addDays(today, INITIAL_DELAY_DAYS);
  for (const event of events) {
    if (event.outcome === "incorrect") repos.readingRetests.schedule(profileId, event, dueOn);
  }
}

export interface ReadingRetestSummary {
  id: string;
  label: string;
  dueOn: ISODate;
  reps: number;
  lapses: number;
}

interface ReadingRetestQueue {
  due: ReadingRetestSummary[];
  upcoming: ReadingRetestSummary[];
  blocked: Array<ReadingRetestSummary & { message: string }>;
  completedCount: number;
}

function questionLabel(item: ReadingRetestRecord, paper: ExamPaperRecord | null): string {
  const label = item.questionNumber === null ? "阅读错题" : `第 ${item.questionNumber} 题`;
  return paper ? `${formatPaperTitle(paper)} · ${label}` : label;
}

function contentIssue(item: ReadingRetestRecord, paper: ExamPaperRecord | null): string | null {
  if (!paper || !supportsReadingRetest(paper.sourceKind)) return "原试卷不可用。";
  if (item.contentVersion !== paper.contentVersion) return "试卷已换版本，原题的复做已暂停。";
  if (!isPaperStartableForPractice(paper)) return "试卷现在属于模考保留。";
  return null;
}

function findQuestion(detail: ReturnType<typeof getPaperDetail>, item: ReadingRetestRecord) {
  const section = detail?.content?.sections.find((section) => section.id === item.sectionId);
  const group = section?.groups.find((group) => group.id === item.groupId);
  const question = group?.questions.find((question) => question.id === item.questionId);
  const questionView = question && toQuestionView(question);
  return group && question && questionView ? { group, question, questionView } : null;
}

const QUESTION_UNAVAILABLE = "原试卷包或这道题当前不可读取。请在真题库检查试卷。";

export function listReadingRetests(repos: Repositories, profileId: string, today: ISODate): ReadingRetestQueue {
  const queue: ReadingRetestQueue = { due: [], upcoming: [], blocked: [], completedCount: 0 };
  const papers = new Map<string, ExamPaperRecord | null>();
  const details = new Map<string, ReturnType<typeof getPaperDetail>>();
  for (const item of repos.readingRetests.list(profileId)) {
    if (item.dueOn === null) {
      queue.completedCount++;
      continue;
    }
    if (!papers.has(item.paperId)) papers.set(item.paperId, repos.papers.getPaper(item.paperId));
    const paper = papers.get(item.paperId) ?? null;
    const sourceLabel = paper?.sourceKind === "test_fixture" ? "测试夹具 · " : "";
    const summary: ReadingRetestSummary = {
      id: item.id,
      dueOn: item.dueOn,
      label: sourceLabel + questionLabel(item, paper),
      reps: item.correctStreak,
      lapses: item.lapses,
    };
    const issue = contentIssue(item, paper);
    if (issue) queue.blocked.push({ ...summary, message: issue });
    else if (item.dueOn > today) queue.upcoming.push(summary);
    else {
      if (!details.has(item.paperId)) details.set(item.paperId, getPaperDetail(repos, item.paperId));
      if (findQuestion(details.get(item.paperId) ?? null, item)) queue.due.push(summary);
      else queue.blocked.push({ ...summary, message: QUESTION_UNAVAILABLE });
    }
  }
  return queue;
}

type Unavailable = { status: "unavailable"; message: string };

function loadReadingRetest(repos: Repositories, profileId: string, itemId: string, today: ISODate) {
  const item = repos.readingRetests.get(profileId, itemId);
  if (!item) return { status: "unavailable", message: "这道复做题已不可用。" } as const;
  if (item.dueOn === null) return { status: "unavailable", message: "这道题的复做已完成。" } as const;
  if (item.dueOn > today) return { status: "unavailable", message: `这道题将在 ${item.dueOn} 到期。` } as const;

  const detail = getPaperDetail(repos, item.paperId);
  const paper = detail?.record ?? null;
  const issue = contentIssue(item, paper);
  if (issue) return { status: "unavailable", message: issue } as const;
  const found = findQuestion(detail, item);
  if (!paper || !found) {
    return { status: "unavailable", message: QUESTION_UNAVAILABLE } as const;
  }

  return {
    status: "ready" as const,
    item, dueOn: item.dueOn, ...found, paper,
  };
}

export function getReadingRetest(
  repos: Repositories, profileId: string, itemId: string, today: ISODate,
): Unavailable | {
  status: "ready";
  attemptKey: string;
  label: string;
  sourceKind: PaperSourceKind;
  verificationStatus: PaperVerificationStatus;
  group: TrainingGroupView;
  question: TrainingQuestionView;
} {
  const loaded = loadReadingRetest(repos, profileId, itemId, today);
  if (loaded.status !== "ready") return loaded;
  return {
    status: "ready",
    attemptKey: retestAttemptKey(loaded.item),
    label: questionLabel(loaded.item, loaded.paper),
    sourceKind: loaded.paper.sourceKind,
    verificationStatus: loaded.paper.verificationStatus,
    group: toTrainingGroupView({ ...loaded.group, questions: [loaded.question] }),
    question: loaded.questionView,
  };
}

// 同一道题会反复到期。旧页面不能把上次的答案算到下一轮，或沿用已被普通训练打断的进度。
function retestAttemptKey(item: ReadingRetestRecord): string {
  return `${item.id}:${item.dueOn}:${item.correctStreak}`;
}

export type ReadingRetestResult =
  | { ok: true; correct: boolean; correctAnswer: string; correctAnswerValue: string; explanation: string | null; nextDueOn: ISODate | null }
  | { ok: false; error: string };

export function submitReadingRetest(
  repos: Repositories, profileId: string, input: { itemId: string; attemptKey: string; choiceId: string }, today: ISODate,
): ReadingRetestResult {
  return repos.transaction(() => {
    const loaded = loadReadingRetest(repos, profileId, input.itemId, today);
    if (loaded.status !== "ready") return { ok: false, error: loaded.message };

    const { item, group, question, questionView, dueOn } = loaded;
    if (input.attemptKey !== retestAttemptKey(item)) {
      return { ok: false, error: "这道题的复做进度已更新。请刷新页面后重新作答。" };
    }
    const choices = questionView.kind === "mcq"
      ? questionView.options.map((option) => option.id)
      : questionView.kind === "matching_statement"
        ? group.paragraphs?.map((paragraph) => paragraph.label)
        : group.wordBank;
    if (!choices?.includes(input.choiceId)) return { ok: false, error: "请从这道题的选项中选择一个答案。" };
    const graded = gradeResponse(question, { questionId: question.id, kind: responseKindOf(question), value: input.choiceId });
    const correct = graded.outcome === "correct";
    const finished = correct && item.correctStreak + 1 >= REQUIRED_CORRECT_RETESTS;
    const nextDueOn = finished ? null : addDays(today, correct ? CORRECT_DELAY_DAYS : INITIAL_DELAY_DAYS);

    if (!repos.readingRetests.recordResult({
      profileId, itemId: item.id, expectedDueOn: dueOn, reviewedOn: today, correct, nextDueOn,
    })) {
      return { ok: false, error: "这次作答已提交。请返回复习队列查看最新安排。" };
    }
    const plan = repos.plan.getPlan(profileId, today);
    for (const task of plan?.tasks ?? []) {
      if (task.status !== "pending" && task.status !== "in_progress") continue;
      const assigned = readingRetestIdsOf(task.contentRef);
      if (assigned.includes(item.id) && assigned.every((id) =>
        repos.readingRetests.get(profileId, id)?.lastReviewedOn === today
      )) {
        repos.plan.completeTask(task.id, nowISO());
      }
    }
    return {
      ok: true, correct, nextDueOn,
      correctAnswer: graded.correctAnswerLabel,
      correctAnswerValue: graded.correctAnswerValue,
      explanation: question.explanation ?? null,
    };
  });
}
