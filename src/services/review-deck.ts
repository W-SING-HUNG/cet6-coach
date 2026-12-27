import { contentRepository } from "@/content";
import { vocabularyExplanation } from "./vocabulary-recap";
import { isReviewDeckTask, reviewDeckIdsOf, REVIEW_MINUTES_PER_ITEM } from "@/domain/review-deck";
import type { ReviewItem, StudyTask } from "@/domain/models";
import type { ISODate } from "@/domain/types";
import type { Repositories } from "@/repositories/ports";

export function getTaskReviewItems(
  repos: Repositories, profileId: string, task: StudyTask, date: ISODate,
): ReviewItem[] {
  if (!isReviewDeckTask(task)) return [];
  const limit = Math.floor(task.estimatedMinutes / REVIEW_MINUTES_PER_ITEM);
  if (limit <= 0) return [];
  const ids = reviewDeckIdsOf(task.contentRef);
  if (ids?.length === 0) return [];
  const due = repos.review.getDueItems(profileId, date);
  if (ids === null) return due.slice(0, limit);

  const byId = new Map(due.map((item) => [item.id, item]));
  return ids.slice(0, limit).flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
}

/** Only scheduled, ungraded self-checks may reveal a solution before completion. */
export function reviewItemView({ id, prompt, skill, dueOn, contentRef, contentItemId }: ReviewItem) {
  const item = { id, prompt, skill, dueOn };
  if (contentRef?.contentType !== "vocabulary_set") return item;
  const set = contentRepository.getItem("vocabulary_set", contentRef.contentId);
  if (set?.type !== "vocabulary_set") return item;
  const entry = set.entries.find(candidate =>
    set.id + ":" + candidate.id === contentItemId && candidate.sentence === prompt);
  if (!entry) return item;
  const solution = entry.choices.find(choice => choice.id === entry.correctChoiceId);
  if (!solution) return item;
  return { ...item, check: { word: solution.label, explanation: vocabularyExplanation(entry) } };
}
