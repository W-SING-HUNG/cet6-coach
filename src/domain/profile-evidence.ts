import type { AnswerAttempt, DimensionResult, SkillProfile } from "./models";
import { asDiagnosticEvidence, deriveRecommendations, deriveWeaknesses, toSkillStates } from "./scoring";
import type { DiagnosticDimension } from "./types";

export function needsHumanReview(dimension: DiagnosticDimension) {
  return dimension === "writing" || dimension === "translation";
}

const tagLabels = new Map([
  ["reading.detail", "阅读细节定位"],
  ["reading.inference", "阅读推断"],
  ["reading.main_idea", "阅读主旨"],
  ["reading.vocab_in_context", "语境猜词"],
  ["vocab.collocation", "词语搭配"],
  ["vocab.confusable_pair", "易混词辨析"],
  ["vocab.near_form", "形近词辨析"],
]);

export function practiceTagLabel(tag: string) {
  return tagLabels.get(tag) ?? tag;
}

/** 旧版未保存写译原文，不能用“没匹配到关键词”补判错误。 */
export function objectiveTags(attempt: AnswerAttempt) {
  if (attempt.correct) return [];
  return [...new Set(attempt.errorTags.filter((tag) => tag && !/^(writing|translation)\./.test(tag)))];
}

/** 已经累积练习的模块只能引用当前估计，不能借用初诊题数解释后来的分数。 */
export function planningEvidence(skills: SkillProfile["skills"], dimensions: DimensionResult[]): DimensionResult[] {
  return Object.values(skills).map((state) => {
    const baseline = dimensions.find((item) => item.dimension === state.skill);
    if (baseline && baseline.gradedItems === state.evidenceCount && baseline.status === state.status &&
        baseline.adjustedScore === state.score) return baseline;
    return {
      dimension: state.skill,
      rawScore: state.score,
      adjustedScore: state.score,
      mastery: state.mastery,
      confidence: state.confidence,
      status: state.status,
      unassessedReason: state.unassessedReason,
      gradedItems: state.evidenceCount,
      skippedItems: 0,
      evidence: [],
    };
  });
}

/** 只读适配旧版快照。保留客观练习的累计结果、原始作答和学习者自己的备注。 */
export function currentProfileEvidence(profile: SkillProfile): SkillProfile {
  if (!profile.basedOnDiagnosticId) return profile;
  const dimensions = profile.dimensions.map(asDiagnosticEvidence);
  const skills = { ...profile.skills };
  const baseline = toSkillStates(dimensions, 0, profile.updatedAt);
  for (const skill of ["writing", "translation"] as const) {
    const previous = skills[skill];
    if (previous) skills[skill] = { ...baseline[skill], lastUpdatedAt: previous.lastUpdatedAt };
  }
  const retained = profile.weaknesses.filter((item) => item.source === "manual" ||
    (item.source === "practice" && !needsHumanReview(item.dimension)));
  return {
    ...profile, skills, dimensions,
    weaknesses: [...deriveWeaknesses(dimensions), ...retained],
    recommendations: deriveRecommendations(planningEvidence(skills, dimensions)),
  };
}
