import type { FullMockResult } from "./models";
import { WRITTEN_EXAM_DURATION_MINUTES } from "./paper";
import { addDays, diffDays } from "@/lib/date";

/** 这些是强化训练的自测门槛，题数不直接换算成六级分数。 */
export const MOCK_STANDARD = {
  windowDays: 14,
  reviewDays: 28,
  gapDays: 3,
  minMinutes: WRITTEN_EXAM_DURATION_MINUTES - 10, // 验收允许略早完成，明显短于四段总时长的成绩仅留作复盘。
  maxMinutes: WRITTEN_EXAM_DURATION_MINUTES,
  listening: 20,
  reading: 24,
} as const;

export const SPRINT_TARGET = 600;

/** 冲刺目标要求听读各答对至少九成。切换目标只改变本次判断，不重写成绩。 */
export function mockStandard(targetScore?: number) {
  return targetScore !== undefined && targetScore >= SPRINT_TARGET
    ? { ...MOCK_STANDARD, listening: 23, reading: 27 }
    : MOCK_STANDARD;
}

export function mockGaps(row: Pick<FullMockResult, "listening" | "reading">, targetScore?: number) {
  const target = mockStandard(targetScore);
  return {
    listening: Math.max(0, target.listening - row.listening),
    reading: Math.max(0, target.reading - row.reading),
  };
}

export function normalizeMockPaper(paper: string): string {
  return paper.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
}

/** 旧库中的 paper_key 不变。复制卷名时带入的零宽字符、方向标记等不应让同卷变成新卷。 */
export function cleanMockPaper(paper: string): string {
  return paper.replace(/[\p{Cc}\p{Default_Ignorable_Code_Point}]/gu, "").trim();
}

export function mockPaperIdentity(paper: string): string {
  return normalizeMockPaper(cleanMockPaper(paper));
}

/** 未通过这些检查的记录仍可复盘，不能作为能力证据。 */
export function mockLimitations(row: FullMockResult, history: readonly FullMockResult[] = []): string[] {
  const issues: string[] = [];
  const key = mockPaperIdentity(row.paper);
  if (!row.fresh || !key || history.some((prev) => prev.date < row.date && mockPaperIdentity(prev.paper) === key)) {
    issues.push("未确认是首次作答的新卷");
  }
  if (!row.strict) issues.push("未确认独立限时完成四部分");
  const { minMinutes, maxMinutes } = MOCK_STANDARD;
  if (!Number.isInteger(row.elapsedMinutes) || row.elapsedMinutes < minMinutes || row.elapsedMinutes > maxMinutes) {
    issues.push(`用时 ${row.elapsedMinutes} 分钟，不在训练要求的 ${minMinutes}–${maxMinutes} 分钟内`);
  }
  if (!Number.isInteger(row.listening) || row.listening < 0 || row.listening > 25 ||
      !Number.isInteger(row.reading) || row.reading < 0 || row.reading > 30) {
    issues.push("答对题数不在有效范围内");
  }
  return issues;
}

export function isTimedMock(row: FullMockResult) {
  return !mockLimitations(row).length;
}

export function gapReasons(row: FullMockResult, targetScore?: number) {
  const gaps = mockGaps(row, targetScore);
  const issues: string[] = [];
  if (gaps.listening) issues.push(`听力还差 ${gaps.listening} 题`);
  if (gaps.reading) issues.push(`阅读还差 ${gaps.reading} 题`);
  return issues;
}

export function pendingReviews(row: FullMockResult): string[] {
  return [!row.writingPassed && "作文", !row.translationPassed && "翻译"].filter((name): name is string => !!name);
}

/** 保留已经做过、只待复核就有可能达标的试卷。排期占位不等于通过验收。 */
export function isMockCandidate(row: FullMockResult, history: readonly FullMockResult[], targetScore?: number) {
  return !row.reviewFailed && !mockLimitations(row, history).length && !gapReasons(row, targetScore).length;
}

export function isAwaitingReview(row: FullMockResult, history: readonly FullMockResult[] = [], targetScore?: number) {
  return pendingReviews(row).length > 0 && isMockCandidate(row, history, targetScore);
}

export interface MockAssessment {
  /** 这轮的历史验收结果与现在是否适宜减量分别保存。 */
  ready: boolean;
  canReduce: boolean;
  reviewOn: string | null;
  qualifying: number;
  checks: { date: string; issues: string[] }[];
  message: string;
}

/** 不挑选高分卷。最近一次不合格时不能跳过它来凑出两份。 */
export function assessMocks(
  results: readonly FullMockResult[], endOn: string, checkpointStart?: string, targetScore?: number, asOf = endOn,
): MockAssessment {
  const { windowDays, gapDays, reviewDays } = MOCK_STANDARD;
  const from = addDays(endOn, 1 - windowDays);
  const pair = results
    .filter((item) => item.date >= from && item.date <= endOn && item.date <= asOf && (!checkpointStart || item.date >= checkpointStart))
    .sort((a, b) => a.date.localeCompare(b.date)).slice(-2);
  const checks = pair.map((item) => {
    const issues = mockLimitations(item, results);
    if (!issues.length) {
      issues.push(...gapReasons(item, targetScore));
      const pending = pendingReviews(item);
      if (item.reviewFailed) issues.push(pending.length === 1 ? pending[0] + "复核未通过" : "写译复核有未通过项");
      else if (pending.length) issues.push(pending.join("和") + "尚未确认复核通过");
    }
    return { date: item.date, issues };
  });
  const qualifying = checks.filter((check) => !check.issues.length).length;
  const incomplete = (message: string): MockAssessment => ({
    ready: false, canReduce: false, reviewOn: null, qualifying, checks, message,
  });
  if (!pair.length) return incomplete("还没有验收期内的整卷记录。提前留好两份不同的新卷，按正式流程分两天完成。");
  const advice: string[] = [];
  const waiting = pair.filter((row) => isAwaitingReview(row, results, targetScore)).length;
  if (waiting) advice.push(`有 ${waiting} 份整卷听读已达标，写译还在等复核。拿到结果后请在原记录补填，无需为待批的卷子重考。`);
  if (qualifying + waiting < pair.length) {
    advice.push("请核对下方标出的记录和批改结果。确实未达标时，先订正，再换新卷复测。");
  }
  if (pair.length < 2) advice.push(`验收需两份达标的新卷，日期至少相隔 ${gapDays} 天。`);
  else {
    const [first, last] = pair;
    if (first.cycleId !== last.cycleId || mockPaperIdentity(first.paper) === mockPaperIdentity(last.paper)) {
      advice.push("需要同一轮的两份不同试卷。");
    }
    const gap = diffDays(first.date, last.date);
    if (gap < gapDays) advice.push(`两次只相隔 ${gap} 天，至少需要 ${gapDays} 天。`);
  }
  if (advice.length) return incomplete(advice.join(""));
  const reviewOn = addDays(pair[1].date, reviewDays);
  const canReduce = asOf < reviewOn;
  return {
    ready: true, qualifying, checks, reviewOn, canReduce,
    message: canReduce
      ? `最近两份新卷都达到本轮训练标准。开学后可试行减量，建议在 ${reviewOn} 用新卷复测。`
      : `本轮验收时已达标。最近一次验收距今已满 ${reviewDays} 天，先用新卷复测，再决定是否维持低强度。`,
  };
}
