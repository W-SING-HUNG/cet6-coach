import { contentRepository } from "@/content";
import { vocabularyExplanation } from "./vocabulary-recap";
import { isReviewDeckTask, nextWordInterval, reviewDeckIdsOf, REVIEW_MINUTES_PER_ITEM } from "@/domain/review-deck";
import type { ReviewItem, StudyTask } from "@/domain/models";
import type { ISODate } from "@/domain/types";
import { addDays } from "@/lib/date";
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
export function reviewItemView(source: ReviewItem) {
  const { id, prompt, skill, dueOn, contentRef, contentItemId } = source;
  const item = { id, prompt, skill, dueOn };
  if (contentRef?.contentType !== "vocabulary_set") return item;
  const set = contentRepository.getItem("vocabulary_set", contentRef.contentId);
  if (set?.type !== "vocabulary_set") return item;
  const entry = set.entries.find(candidate =>
    set.id + ":" + candidate.id === contentItemId && candidate.sentence === prompt);
  if (!entry) return item;
  const solution = entry.choices.find(choice => choice.id === entry.correctChoiceId);
  if (!solution) return item;
  return { ...item, check: {
    word: solution.label, explanation: vocabularyExplanation(entry), nextDays: nextWordInterval(source),
  } };
}

export function reviewSummary(date: ISODate, total: number, gaps: number[], showIntervals: boolean) {
  const summary = [`本次记录 ${gaps.length} / ${total} 项。`];
  if (gaps.length < total) summary.push(`其余 ${total - gaps.length} 项保留在复习队列。`);
  if (showIntervals) {
    if (gaps.length === 1) {
      summary.push(`下次到期日为 ${addDays(date, gaps[0])}。`);
    } else {
      const groups = new Map<number, number>();
      for (const days of gaps) groups.set(days, (groups.get(days) ?? 0) + 1);
      const labels = [...groups].sort(([a], [b]) => a - b).map(([days, count]) =>
        `${count} 项${days === 1 ? "明天" : `在 ${days} 天后`}到期`);
      summary.push(labels.join("，") + "。");
    }
  } else if (gaps.length === total) summary.push("复习安排已更新。");
  return summary.join("");
}
