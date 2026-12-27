import { diffDays } from "@/lib/date";
import type { ReviewItem, StudyTask, TaskContentRef } from "./models";

const ITEMS_PREFIX = "items:";
export const REVIEW_MINUTES_PER_ITEM = 3;
export const RECALL_WORD_LIMIT = 80;

/** Scheduled gaps, not time away from study. On time this gives days 1, 3, 7, 21, then monthly. */
export function nextWordInterval({ lastReviewedOn, dueOn, reps }: Pick<ReviewItem, "lastReviewedOn" | "dueOn" | "reps">) {
  const gap = lastReviewedOn && reps > 0 ? diffDays(lastReviewedOn, dueOn) : 0;
  if (gap === 2) return 4;
  if (gap === 4) return 14;
  if (gap === 14 || gap === 30) return 30;
  return 2;
}

/** The target is the original word in this sentence. Synonyms do not establish recall of that word. */
export function wordRecallGap(input: string, target: { word: string; nextDays: number }) {
  const normalize = (word: string) => word.normalize("NFKC").trim().toLowerCase();
  const answer = normalize(input);
  return answer && answer === normalize(target.word) ? target.nextDays : 1;
}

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
