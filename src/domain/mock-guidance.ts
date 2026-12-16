import { diffDays } from "@/lib/date";
import type { FullMockResult } from "./models";
import { SKILL_LABELS, type Skill } from "./types";
import { gapReasons, MOCK_STANDARD, mockGaps, mockLimitations, mockStandard, pendingReviews } from "./full-mock";

type MeasuredSkill = "listening" | "reading";

export type DrillStrategy = {
  level: "rebuild" | "bridge" | "pace";
  method: string;
  change: string;
  repeat: boolean;
};

export interface MockGuidance {
  strategies?: Partial<Record<MeasuredSkill, DrillStrategy>>;
  kind: "none" | "stale" | "excluded" | "review" | "met" | "single" | "repeated";
  focus: MeasuredSkill | null;
  /** 仅在明确未通过且能定位科目时才安排专项。 */
  review: "writing" | "translation" | null;
  reason: string;
  next: string;
}

/** 若两项都不足，比较各自离训练线还差的题数占比。同等差距时听力先练，不作能力排名。 */
function objectiveFocus(gaps: ReturnType<typeof mockGaps>): MeasuredSkill | null {
  if (!gaps.listening && !gaps.reading) return null;
  return gaps.listening * 30 >= gaps.reading * 25 ? "listening" : "reading";
}

/** 仅在批改确认未通过且能定位科目时加练写译。 */
export function mockFocus(row?: FullMockResult, targetScore?: number): Skill | null {
  if (!row || mockLimitations(row).length) return null;
  return objectiveFocus(mockGaps(row, targetScore)) ??
    (row.reviewFailed && row.writingPassed !== row.translationPassed ? (row.writingPassed ? "translation" : "writing") : null);
}

// 分档用于选材料量与练法，不作能力分级。换卷的难度可能不同，只描述题数变化。
const methods = {
  listening: {
    rebuild: "拆段精听。先盲听一个短片段并作答，核对原文后只听写卡住的两三句。最后换一个未听过的片段，原速只听一遍验证。",
    bridge: "分组练习。先完整听一组，再重听错题附近的两句并复述。换一组原速录音，记录首答。",
    pace: "限时首听。用原速完成新题，只回放失分处。再换一段，只听一遍独立作答，核对是否再犯同类错误。",
  },
  reading: {
    rebuild: "拆段定位。选一个段落和一至两题，圈出主干与限定词，逐项找证据。合上解析，换一段同类新题验证。",
    bridge: "分组练习。先找出题干和原文的两组同义改写，核对干扰项，再独立完成同题型的新题。",
    pace: "限时做一组新题。只给错题和猜对的题标出依据，换一组题检查相同用时下的首答。",
  },
};
const alternatives = {
  listening: "换练法。先盲听，再只看原文答一次。若看完才会，回到音频辨音。仍不会就先理清句意，再换新片段。",
  reading: "换练法。先遮住选项复述段意，再独立定位。分清是没有找到依据，还是找对句子却误读了限定词，最后换新题。",
};

/** 输入只含本轮记录。仅比较相邻两次，不跨过不合格的记录推断原因或趋势。 */
export function mockGuidance(
  results: readonly FullMockResult[], today: string, targetScore?: number,
): MockGuidance {
  const rows = results.filter((row) => row.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const last = rows.at(-1);
  const empty = { focus: null, review: null };
  if (!last) return { ...empty, kind: "none", reason: "", next: "先做一套新卷摸底。" };
  const limitations = mockLimitations(last, rows);
  if (limitations.length) return {
    ...empty, kind: "excluded", reason: `${last.date} 的记录仅供复盘。${limitations.join("，")}。`,
    next: "核对记录，之后用新卷完整模拟。在此之前各项轮练。",
  };
  const { windowDays, gapDays } = MOCK_STANDARD;
  if (diffDays(last.date, today) >= windowDays) return {
    ...empty, kind: "stale", reason: `最近 ${windowDays} 天没有新的整卷依据。`,
    next: "恢复各项轮练，下次整卷后再调整重点。",
  };
  const pending = pendingReviews(last);
  const reminder = last.reviewFailed ? "写译复核有未通过项，请按批改意见重写后再测。" : pending.length ? `${pending.join("和")}还需核对批改结果，暂不判断能力。` : "";
  const gaps = mockGaps(last, targetScore);
  const firstChoice = mockFocus(last, targetScore);
  if (firstChoice !== "listening" && firstChoice !== "reading") {
    if (pending.length) return {
      ...empty, kind: "review",
      review: last.reviewFailed && pending.length === 1 ? firstChoice : null,
      reason: `${last.date} 听读达到训练线。${reminder}`,
      next: last.reviewFailed ? "保留原卷结果，订正后用另一份新卷验证。" : "有批改结果后，在这份卷的「订正」中更新复核情况。",
    };
    return { ...empty, kind: "met", reason: "最近一份卷的各项达到训练要求。", next: "按原计划轮练，整轮结果看验收。" };
  }

  const previous = rows.at(-2);
  const compare = previous && previous.cycleId === last.cycleId &&
    diffDays(previous.date, today) < MOCK_STANDARD.reviewDays && diffDays(previous.date, last.date) >= gapDays &&
    mockLimitations(previous, rows).length === 0;
  const comparable = compare && diffDays(previous.date, today) < windowDays;
  const before = comparable ? mockGaps(previous, targetScore) : null;
  const repeated = before && objectiveFocus({
    listening: before.listening ? gaps.listening : 0,
    reading: before.reading ? gaps.reading : 0,
  });
  const focus = repeated ?? firstChoice;
  const strategies: NonNullable<MockGuidance["strategies"]> = {};
  for (const skill of ["listening", "reading"] as const) {
    const gap = gaps[skill];
    if (!gap) continue;
    const level = gap >= (skill === "listening" ? 5 : 6) ? "rebuild" : gap <= 2 ? "pace" : "bridge";
    const delta = compare ? last[skill] - previous[skill] : null;
    const change = !previous || delta === null ? "" : `和 ${previous.date} 相比，${SKILL_LABELS[skill]}${delta === 0 ? "答对数持平" :
      (delta > 0 ? "多" : "少") + "答对 " + Math.abs(delta) + " 题"}。不同试卷难度有差异。`;
    const retry = previous && delta !== null && delta <= 0 && previous[skill] < mockStandard(targetScore)[skill];
    strategies[skill] = { level, change, repeat: !!before?.[skill],
      method: retry ? alternatives[skill] : methods[skill][level] };
  }
  const strategy = strategies[focus]!;
  const label = SKILL_LABELS[focus];
  const total = focus === "listening" ? 25 : 30;
  const bar = mockStandard(targetScore)[focus];
  const proof = `${last.date} ${label} ${last[focus]}/${total}，训练线 ${bar}/${total}。`;
  const reason = repeated && previous
    ? `${previous.date} ${label} ${previous[focus]}/${total}，${proof}两次均未达线，先练${label}。`
    : `${proof}先用新题核实${label}，单次结果不判定长期弱项。`;
  return {
    kind: repeated ? "repeated" : "single", focus, strategies, review: null, reason,
    next: `最近一卷${gapReasons(last, targetScore).join("，")}。${strategy.change}${strategy.method}${reminder}`,
  };
}
