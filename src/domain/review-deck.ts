import type { StudyTask, TaskContentRef } from "./models";

const ITEMS_PREFIX = "items:";
export const REVIEW_MINUTES_PER_ITEM = 3;

export function isReviewDeckTask(task: StudyTask): boolean {
  return task.contentRef?.contentType === "review_deck" ||
    (task.kind === "review" && task.contentRef?.contentType !== "reading_retest");
}

export function scheduledReviewDeckRef(ids: readonly string[]): TaskContentRef {
  return { contentType: "review_deck", contentId: ITEMS_PREFIX + JSON.stringify(ids) };
}

/** Old plans refer to a dated queue. A malformed scoped reference means an empty deck. */
export function reviewDeckIdsOf(ref: TaskContentRef | null): string[] | null {
  if (ref?.contentType !== "review_deck" || !ref.contentId.startsWith(ITEMS_PREFIX)) return null;
  try {
    const decoded: unknown = JSON.parse(ref.contentId.slice(ITEMS_PREFIX.length));
    if (Array.isArray(decoded) && decoded.every((id): id is string => typeof id === "string" && id.length > 0)) {
      return [...new Set(decoded)];
    }
  } catch {
    // Keep invalid scoped references from falling back to the learner's whole queue.
  }
  return [];
}
