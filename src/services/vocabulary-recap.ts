import { createHash } from "node:crypto";
import type { VocabularyEntry, VocabularySetContent } from "@/content/types";
import type { Repositories } from "@/repositories/ports";
import type { SubmissionFeedback, TaskDetail } from "./practice";

export type VocabularyRecap = {
  summary: string;
  feedback: SubmissionFeedback | null;
  choices: Record<string, string>;
};

export function vocabularyExplanation({ word, phonetic, definition }: VocabularyEntry) {
  const meaning = definition.startsWith(word + "：") ? definition.slice(word.length + 1) : definition;
  return [word, phonetic, meaning].filter(Boolean).join(" ");
}

/** Match the original order and wording, even if an exercise later reuses the same IDs. */
export function vocabularyRevision(content: VocabularySetContent) {
  const entries = content.entries.map(entry => [
    entry.id, entry.sentence, entry.choices.map(choice => [choice.id, choice.label]), entry.correctChoiceId,
  ]);
  const revision = createHash("sha256").update(JSON.stringify(entries)).digest("hex");
  return `${content.id}:${revision}`;
}

/** A recap is read-only. Older sessions without individual selections keep their saved summary. */
export function getVocabularyRecap(
  repos: Repositories, profileId: string, { task, content }: TaskDetail,
): VocabularyRecap | null {
  if (task.kind !== "vocabulary_recall" || task.status !== "completed" ||
    repos.plan.getPlanById(task.planId)?.profileId !== profileId) return null;
  const session = repos.records.getSessionForTask(profileId, task.id);
  if (!session || session.kind !== task.kind) return null;
  const summary = session.feedbackSummary;
  const summaryOnly = { summary, feedback: null, choices: {} };
  if (content?.type !== "vocabulary_set" || task.contentRef?.contentId !== content.id || !session.totalCount) return summaryOnly;

  const attempts = repos.records.listTaskAttempts(profileId, task.id);
  const byItem = new Map(attempts.map(attempt => [attempt.contentItemId, attempt]));
  if (attempts.length !== session.totalCount || byItem.size !== attempts.length ||
    attempts.filter(attempt => attempt.correct).length !== session.correctCount) return summaryOnly;

  const revision = vocabularyRevision(content);
  const choices: Record<string, string> = {};
  const details: SubmissionFeedback["details"] = [];
  for (const entry of content.entries) {
    const attempt = byItem.get(`${revision}:${entry.id}`);
    if (!attempt) continue;
    const selected = entry.choices.find(option => option.id === attempt.choiceId);
    const solution = entry.choices.find(option => option.id === entry.correctChoiceId);
    if (!selected || !solution || attempt.createdAt !== session.finishedAt ||
      attempt.correct !== (selected.id === solution.id)) return summaryOnly;

    choices[entry.id] = selected.id;
    details.push({
      questionId: entry.id, prompt: entry.sentence, correct: attempt.correct,
      correctAnswer: solution.label, explanation: attempt.feedback,
    });
  }
  if (details.length !== session.totalCount) return summaryOnly;
  return {
    summary, choices,
    feedback: {
      taskId: task.id, score: session.score, durationMinutes: session.durationMinutes, summary,
      correctCount: session.correctCount, totalCount: session.totalCount,
      unanswered: content.entries.length - session.totalCount, details,
      gradedBy: "local-rubric", disclaimer: null, reviewItemsCreated: 0, newWeaknesses: [], errorTags: [],
    },
  };
}
