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
