import type {
  ConfidenceLevel,
  DiagnosticAnswer,
  DiagnosticItem,
  DimensionResult,
  Recommendation,
  SkillState,
  Weakness,
} from "./models";
import {
  DIAGNOSTIC_DIMENSIONS,
  DIMENSION_EVIDENCE_REQUIREMENTS,
  DIMENSION_LABELS,
  SKILL_WEIGHTS,
  VOCABULARY_FEEDS,
  isValidlyAssessable,
  type AssessmentStatus,
  type DiagnosticDimension,
  type MasteryLevel,
  type Skill,
} from "./types";


/** 每个维度至少需要多少道有效题才算"中等置信"。 */
const CONFIDENCE_ITEM_THRESHOLDS = { low: 0, medium: 3, high: 6 } as const;

/**
 * 贝叶斯式收缩：把观测正确率向先验 0.5 拉，n 越大越信任观测值。
 *
 * 取值 1.6 是刻意的：它让 5 题全对收敛到 88 分左右（而不是满分），
 * 因为 5 道题本身不足以证明"稳固"；同时不会强到把真实的高分表现压成平庸。
 * 这个常数只影响估计的保守程度，不影响排序方向。
 */
const PRIOR_STRENGTH = 1.6;

/** 主观题及格阈值：覆盖一半以上评分要点视为达标。 */
export const RUBRIC_PASS_THRESHOLD = 0.5;

export function scoreChoiceItem(item: DiagnosticItem, answer: DiagnosticAnswer | undefined): {
  correct: boolean | null;
  earned: number;
  max: number;
  skipped: boolean;
} {
  const max = 1;
  if (item.type === "pending_media") {
    return { correct: null, earned: 0, max: 0, skipped: false };
  }
  if (!answer || answer.skipped) {
    return { correct: null, earned: 0, max, skipped: true };
  }
  if (item.type === "mcq") {
    const correct = answer.choiceId !== null && answer.choiceId === item.correctChoiceId;
    return { correct, earned: correct ? 1 : 0, max, skipped: false };
  }
  if (item.type === "short_text") {
    const text = (answer.text ?? "").trim();
    // 留空等于未作答，按"证据不足"处理，与主动跳过同等对待
    if (text.length === 0) {
      return { correct: null, earned: 0, max, skipped: true };
    }
    // 主观题走本地 rubric 评分（确定性关键词覆盖），支持部分得分。
    // 它衡量"评分要点是否被覆盖"，不衡量表达质量 —— 这一限制在 UI 中如实标注。
    const rubric = gradeWithRubric(text, item.rubricPoints ?? []);
    return {
      correct: rubric.score >= RUBRIC_PASS_THRESHOLD,
      earned: rubric.score,
      max,
      skipped: false,
    };
  }
  // pending_media 等尚无执行方式的题型：不产生分数，也不算答错
  return { correct: null, earned: 0, max, skipped: false };
}

export function gradeWithRubric(
  text: string,
  rubricPoints: string[],
): { score: number; matched: string[]; missed: string[] } {
  const normalized = text.toLowerCase();
  const matched: string[] = [];
  const missed: string[] = [];
  for (const point of rubricPoints) {
    const keywords = point
      .toLowerCase()
      .split(/[^a-z0-9']+/i)
      .filter((token) => token.length >= 4);
    const hit = keywords.length === 0 ? false : keywords.some((token) => normalized.includes(token));
    if (hit) {
      matched.push(point);
    } else {
      missed.push(point);
    }
  }
  const total = rubricPoints.length || 1;
  return { score: matched.length / total, matched, missed };
}

/**
 * 由分数得出**方向性**等级。这是"表现落在哪一档"，不含证据量判断。
 * 证据量由 `AssessmentStatus` 表达，两者刻意分离（见 types.ts 的语义契约）。
 */
export function masteryFromScore(adjustedScore: number): MasteryLevel {
  if (adjustedScore < 40) return "weak";
  if (adjustedScore < 58) return "developing";
  if (adjustedScore < 78) return "solid";
  return "strong";
}

/**
 * 唯一的主等级入口。
 *
 * 不变式（tests/diagnostic-semantics.test.ts 守护）：
 * - `assessed` ⇒ mastery ≠ unknown（有方向性结论）
 * - `insufficient_evidence` / `unassessed` ⇒ mastery = unknown（不下结论）
 *
 * 旧实现用 `confidence === "low"` 强制返回 unknown，导致
 * `assessed + low confidence ⇒ mastery unknown` 这一自相矛盾的状态：
 * 系统同时断言"已评估"和"信息不足"。现在 confidence 只描述估计的宽窄，
 * 不再决定"有没有结论"。
 */
export function toMastery(adjustedScore: number, status: AssessmentStatus): MasteryLevel {
  if (status !== "assessed") return "unknown";
  return masteryFromScore(adjustedScore);
}

/**
 * 一致性自检：状态与等级是否矛盾。
 * 供测试与开发期断言使用，不参与生产分支。
 */
export function isCoherentAssessment(status: AssessmentStatus, mastery: MasteryLevel): boolean {
  if (status === "assessed") return mastery !== "unknown";
  return mastery === "unknown";
}

export function toConfidence(totalItems: number, skipped: number): ConfidenceLevel {
  const effective = totalItems - Math.min(skipped, totalItems);
  if (effective >= CONFIDENCE_ITEM_THRESHOLDS.high) return "high";
  if (effective >= CONFIDENCE_ITEM_THRESHOLDS.medium) return "medium";
  return "low";
}

/**
 * 按该维度的实际测量设计判定证据是否充足。
 *
 * 不使用跨维度统一的题量阈值 —— 写作的测量单位是"一篇作文"（1 个样本即完整），
 * 词汇是"多道客观题"（需跨越单一考点）。要求定义在 DIMENSION_EVIDENCE_REQUIREMENTS。
 *
 * 缺少有效测量工具的维度（如无音频的听力）恒返回 false：
 * 不存在"样本数够多就能测出听力理解"的情形，因为缺的是**工具**而不是样本量。
 */
export function hasSufficientEvidence(dimension: DiagnosticDimension, gradedItems: number): boolean {
  if (!isValidlyAssessable(dimension)) return false;
  const requirement = DIMENSION_EVIDENCE_REQUIREMENTS[dimension];
  return gradedItems >= requirement.minValidItems;
}

/**
 * 未评估维度的说明文案。
 * 必须解释"缺什么"，而不是让用户以为系统坏了或以为自己很差。
 */
const UNASSESSED_REASONS: Partial<Record<DiagnosticDimension, string>> = {
  listening:
    "CET-6 听力考的是长对话、篇章与讲座的音频理解，需要真实音频刺激才能测量。" +
    "本次诊断没有提供音频，听力尚未有效评估，不计作漏答。",
};

export function scoreDimensions(
  items: DiagnosticItem[],
  answers: DiagnosticAnswer[],
): DimensionResult[] {
  const answerByItem = new Map(answers.map((a) => [a.itemId, a]));

  return DIAGNOSTIC_DIMENSIONS.map((dimension) => {
    const dimensionItems = items.filter((i) => i.dimension === dimension);
    const evidence = dimensionItems.map((item) => {
      const answer = answerByItem.get(item.id);
      const graded = scoreChoiceItem(item, answer);
      return {
        itemId: item.id,
        dimension,
        correct: graded.correct,
        earnedPoints: graded.earned,
        maxPoints: graded.max,
        skipped: graded.skipped,
      };
    });

    const graded = evidence.filter((e) => !e.skipped && e.correct !== null);
    const skippedItems = evidence.filter((e) => e.skipped).length;
    const earned = graded.reduce((sum, e) => sum + e.earnedPoints, 0);
    const maxPoints = graded.reduce((sum, e) => sum + e.maxPoints, 0);
    const rawScore = maxPoints === 0 ? 0 : Math.round((earned / maxPoints) * 100);

    // 缺少有效测量工具 → 直接返回 unassessed。
    // 此时 score / mastery / confidence 一律不构成能力结论，
    // 尤其不能因为"没做过"就落到 low confidence 再被读成"弱项"。
    if (!isValidlyAssessable(dimension)) {
      return {
        dimension,
        rawScore: 0,
        adjustedScore: 0,
        mastery: "unknown" as MasteryLevel,
        confidence: "low" as ConfidenceLevel,
        status: "unassessed" as AssessmentStatus,
        unassessedReason: UNASSESSED_REASONS[dimension] ?? "该维度当前缺少有效测量手段。",
        gradedItems: 0,
        skippedItems,
        evidence,
      };
    }

    const status: AssessmentStatus = hasSufficientEvidence(dimension, graded.length)
      ? "assessed"
      : "insufficient_evidence";
    const confidence = toConfidence(graded.length + skippedItems, skippedItems);
    // 收缩估计：低证据时结果向 50 靠拢，防止小样本噪声当成能力。
    const adjustedRatio = (earned + PRIOR_STRENGTH * 0.5) / (maxPoints + PRIOR_STRENGTH);
    const adjustedScore = Math.round(adjustedRatio * 100);

    return {
      dimension,
      rawScore,
      adjustedScore,
      mastery: toMastery(adjustedScore, status),
      confidence,
      status,
      unassessedReason: null,
      gradedItems: graded.length,
      skippedItems,
      evidence,
    };
  });
}

/** 把词汇表现折进依赖词汇的计分模块。词汇权重低于模块自身表现。 */
export function applyVocabularyInfluence(results: DimensionResult[]): DimensionResult[] {
  const vocabulary = results.find((r) => r.dimension === "vocabulary");
  if (!vocabulary || vocabulary.status !== "assessed" || vocabulary.confidence === "low") return results;

  const blend = 0.25;
  return results.map((result) => {
    if (result.dimension === "vocabulary") return result;
    // 未评估维度不得被其他维度的分数"填充" —— 它必须保持 unassessed
    if (result.status !== "assessed") return result;
    if (!VOCABULARY_FEEDS.includes(result.dimension as Skill)) return result;
    const blended = Math.round(result.adjustedScore * (1 - blend) + vocabulary.adjustedScore * blend);
    return {
      ...result,
      adjustedScore: blended,
      // 词汇影响只调整分数，不改变该维度自身的评估状态与结论存在性
      mastery: toMastery(blended, result.status),
    };
  });
}

/**
 * 初诊的写译任务只记录作答。低层 rubric 能检查字面命中，无法判定内容质量。
 * 保存、重读历史画像和生成建议时均走此转换，原来的作答与题目汇总不变。
 */
export function asDiagnosticEvidence(result: DimensionResult): DimensionResult {
  if (result.dimension !== "writing" && result.dimension !== "translation") return result;
  return {
    ...result,
    status: result.status === "unassessed" ? "unassessed" : "insufficient_evidence",
    rawScore: 0,
    adjustedScore: 0,
    mastery: "unknown",
    confidence: "low",
    gradedItems: 0,
    evidence: result.evidence.map((item) => ({ ...item, correct: null, earnedPoints: 0, maxPoints: 0 })),
  };
}

export const DIAGNOSTIC_RECHECK_PERCENT = 60;

const CHECK_NEXT: Record<DiagnosticDimension, string> = {
  vocabulary: "先核对每道题的上下文或音标，再换一个例句检查是否还会选错。",
  listening: "换一段没听过的录音，首遍作答后回听关键句。",
  reading: "这组题来自同一篇文章。先给错题找原文依据，再用另一篇新文章核实。",
  writing: "请批改者核对立场、论证和表达，再独立改写一段。",
  translation: "请批改者对照原文检查信息是否完整，再遮住参考答案重译。",
};

/** 实际答题证据与模型调整值分开。汇总画像没有逐题证据时不能反推题数。 */
export function objectiveSummary(result: DimensionResult) {
  if (result.dimension !== "vocabulary" && result.dimension !== "reading") return null;
  const samples = result.evidence.filter((row) => !row.skipped && row.correct !== null);
  if (samples.length === 0 || samples.length !== result.gradedItems) return null;
  const hits = samples.filter((row) => row.correct).length;
  return { hits, total: samples.length, text: `本次${DIMENSION_LABELS[result.dimension]}答对 ${hits}/${samples.length} 题`, percent: hits * 100 / samples.length };
}

/** 仅按该项实际作答调整初始顺序，避免词汇混合分遮住阅读失分或造成额外加练。 */
function practiceSignal(result: DimensionResult) {
  return objectiveSummary(result)?.percent ?? result.adjustedScore;
}

/** 逐题写译记录来自初诊的字面检查。日常训练汇总另有自己的能力来源。 */
function isKeywordSample(result: DimensionResult) {
  return (result.dimension === "writing" || result.dimension === "translation") && result.evidence.length > 0;
}

/**
 * 未评估维度的说明条目（不是弱项）。
 *
 * 产品需要能表达"重要但尚未测量"，这与"你的听力很弱"是完全不同的结论。
 * 因此它走独立字段，不混进 weaknesses 数组 —— 一旦混进去，
 * 下游（planner 加权、UI 红色警示、进度统计）都会把它当成问题处理。
 */
export interface UnassessedNotice {
  dimension: DiagnosticDimension;
  affectedSkills: Skill[];
  label: string;
  detail: string;
  /** 后续需要什么才能建立测量 */
  nextStep: string;
}

export function deriveUnassessedNotices(results: DimensionResult[]): UnassessedNotice[] {
  return results
    .filter((result) => result.status === "unassessed")
    .map((result) => ({
      dimension: result.dimension,
      affectedSkills: [result.dimension as Skill],
      label: `${DIMENSION_LABELS[result.dimension]}尚未有效评估`,
      detail: result.unassessedReason ?? "该维度当前缺少有效测量手段。",
      nextStep: result.dimension === "listening"
        ? "用自备六级真题听力录音，首遍连续听完再核对答案。完成整卷后，可在「阶段计划」登记听力答对数。"
        : CHECK_NEXT[result.dimension],
    }));
}

export function deriveWeaknesses(results: DimensionResult[]): Weakness[] {
  const weaknesses: Weakness[] = [];
  for (const result of results) {
    if (result.status !== "assessed" || isKeywordSample(result)) continue;
    const objective = objectiveSummary(result);
    // 一篇阅读只答两题可显示作答情况，但不据此列为弱项。
    if (objective && result.confidence === "low") continue;
    const observed = objective?.percent ?? result.adjustedScore;
    if (observed >= DIAGNOSTIC_RECHECK_PERCENT) continue;
    const severity = observed < 40 ? 3 : observed < 55 ? 2 : 1;
    const affectedSkills: Skill[] =
      result.dimension === "vocabulary" ? VOCABULARY_FEEDS : [result.dimension as Skill];
    // 低置信度的弱项保留，但在文案中标注证据强度，避免被当成定论
    const evidenceNote =
      result.confidence === "low" ? "（样本较少，方向性提示）" : "";
    weaknesses.push({
      id: `diag:${result.dimension}`,
      dimension: result.dimension,
      affectedSkills,
      label: `${DIMENSION_LABELS[result.dimension]} · 建议复查`,
      detail: `${objective?.text ?? "当前估计偏低"}。${CHECK_NEXT[result.dimension]}${evidenceNote}`,
      severity,
      source: "diagnostic",
    });
  }
  return weaknesses.sort((a, b) => b.severity - a.severity);
}

/**
 * 初始训练权重。
 *
 * 基准权重取 CET-6 官方分值（听力 35% / 阅读 35% / 写作 15% / 翻译 15%）。
 *
 * 规则刻意保持两条，且有明确理由：
 * 1. **只有被判定为薄弱的模块获得加权**；稳固和证据不足的模块一律停在官方基准。
 * 2. 加权后的总额必然大于 1，最后统一归一化 —— 也就是说，薄弱的模块拿到的额度
 *    来自所有模块的等比稀释，而不是从"强项"身上额外扣走。
 *
 * 为什么不做"强项倒扣"（实测后修正）：倒扣后再归一化会把额度漏给**完全没有证据**的模块，
 * 数学上权重和仍为 1，语义上却是凭空加权。现在证据不足的模块权重恒 ≤ 官方基准，
 * 没有任何数据支撑的模块不会因为别人表现好而获得更多训练时间。
 */
export function deriveRecommendations(results: DimensionResult[]): Recommendation[] {
  const skillResult = new Map<Skill, DimensionResult>();
  for (const result of results) {
    if (result.dimension === "vocabulary") continue;
    skillResult.set(result.dimension as Skill, result);
  }

  const skills = Object.keys(SKILL_WEIGHTS) as Skill[];
  const weak = new Set<Skill>();
  const raw = new Map<Skill, number>();

  for (const skill of skills) {
    const base = SKILL_WEIGHTS[skill];
    const result = skillResult.get(skill);

    // 未评估 / 证据不足：停在官方基准权重。
    // 关键约束：不得把"未知"读成"最差"而加权 —— 那会把 35% 的时间
    // 押在一个从未测量过的模块上，也会让用户以为听力已经被判定为弱项。
    if (!result || result.status !== "assessed" || result.confidence === "low" || isKeywordSample(result)) {
      raw.set(skill, base);
      continue;
    }

    const gap = DIAGNOSTIC_RECHECK_PERCENT - practiceSignal(result);
    if (gap > 0) {
      weak.add(skill);
      raw.set(skill, base * (1 + Math.min(gap / 100, 0.5)));
    } else {
      raw.set(skill, base);
    }
  }

  const total = [...raw.values()].reduce((a, b) => a + b, 0) || 1;

  return skills
    .map((skill) =>
      buildRecommendation(skill, raw.get(skill)! / total, skillResult.get(skill), weak.has(skill)),
    )
    .sort((a, b) => b.weight - a.weight);
}

function buildRecommendation(
  skill: Skill,
  weight: number,
  result: DimensionResult | undefined,
  isWeak: boolean,
): Recommendation {
  const base = SKILL_WEIGHTS[skill];
  let reason: string;
  const basis = `以卷面占比 ${Math.round(base * 100)}% 为起点`;
  if (result?.status === "unassessed") {
    reason = `本次尚未评估该项，${basis}，不按弱项加练。`;
  } else if (!result || result.status !== "assessed" || result.confidence === "low" || isKeywordSample(result)) {
    const cause = skill === "writing" || skill === "translation" ? "写译质量需要人工复核" : "有效题量较少";
    reason = `${cause}，${basis}，不额外加练。`;
  } else if (isWeak) {
    const summary = objectiveSummary(result);
    reason = summary ? `${summary.text}，低于初诊练习参考线 ${DIAGNOSTIC_RECHECK_PERCENT}%，建议先用新题复查。`
      : `当前练习估计偏弱，${basis}，暂时增加练习比重。`;
  } else {
    reason = `${basis}，本次不额外加练。请用新题继续检验。`;
  }
  return {
    skill,
    dimension: skill as DiagnosticDimension,
    reason,
    weight: Number(weight.toFixed(4)),
    priority: isWeak ? ("core" as const) : ("recommended" as const),
  };
}

/**
 * 把维度结果折算成四个计分模块的能力状态。
 *
 * `unassessed` 模块的 score 仅作占位（不参与任何比较），
 * 由 status 字段承载真实语义 —— 这样 UI 与 planner 都无法"顺手"拿 score 当结论。
 */
export function toSkillStates(
  results: DimensionResult[],
  evidenceCount: number,
  updatedAt: string,
): Record<Skill, SkillState> {
  const byDim = new Map(results.map((r) => [r.dimension, r]));

  return Object.fromEntries(
    (Object.keys(SKILL_WEIGHTS) as Skill[]).map((skill) => {
      const result = byDim.get(skill);
      const status: AssessmentStatus = result?.status ?? "insufficient_evidence";
      const confidence = result?.confidence ?? "low";
      // unassessed 时 score 不构成测量结果，统一记 0 并靠 status 表达语义，
      // 避免"占位 50"被误读为"中等水平"。
      const score = status === "unassessed" ? 0 : (result?.adjustedScore ?? 0);
      const state: SkillState = {
        skill,
        score,
        mastery: toMastery(score, status),
        confidence,
        status,
        unassessedReason: result?.unassessedReason ?? null,
        evidenceCount: status === "unassessed" ? 0 : (result?.gradedItems ?? evidenceCount),
        lastUpdatedAt: updatedAt,
      };
      return [skill, state];
    }),
  ) as Record<Skill, SkillState>;
}
