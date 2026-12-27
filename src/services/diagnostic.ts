import { DIAGNOSTIC_ITEMS } from "@/content/diagnostic-bank";
import {
  applyVocabularyInfluence,
  asDiagnosticEvidence,
  deriveRecommendations,
  deriveUnassessedNotices,
  deriveWeaknesses,
  scoreDimensions,
  toSkillStates,
} from "@/domain/scoring";
import type { DiagnosticItem, DiagnosticSession } from "@/domain/models";
import type { Repositories } from "@/repositories/ports";
import { nowISO } from "@/lib/date";
import type { DiagnosticAnswerInput } from "@/types/actions";

/**
 * 诊断服务。
 *
 * 流程：创建 session → 保存作答 → 计分 → 写能力画像 → 生成今日计划。
 * 计划在诊断完成时立即生成，因为一条真实的产品路径必须"做完诊断就看到今天该做什么"。
 */

/** One source for the initial estimate, visible questions and question numbers.
 * Keep the full bank for scoring historical sessions. Only send answerable prompts to the browser. */
export function getDiagnosticForm() {
  const items = DIAGNOSTIC_ITEMS.flatMap(item => {
    if (item.type === "pending_media") return [];
    return [{
      id: item.id, type: item.type, dimension: item.dimension,
      prompt: item.prompt, passage: item.passage ?? null,
      choices: item.choices?.map(({ id, label }) => ({ id, label })) ?? null,
      difficulty: item.difficulty, estimatedSeconds: item.estimatedSeconds,
    }];
  });
  const seconds = items.reduce((sum, item) => sum + item.estimatedSeconds, 0);
  return {
    items, minutes: Math.max(1, Math.round(seconds / 60)),
    includesListening: items.some(item => item.dimension === "listening"),
  };
}

export type DiagnosticQuestionView = ReturnType<typeof getDiagnosticForm>["items"][number];

export function getDiagnosticItems(): DiagnosticItem[] {
  return DIAGNOSTIC_ITEMS;
}

export function findItem(itemId: string): DiagnosticItem | null {
  return DIAGNOSTIC_ITEMS.find((item) => item.id === itemId) ?? null;
}

export function startDiagnostic(repos: Repositories, profileId: string): DiagnosticSession {
  const itemIds = DIAGNOSTIC_ITEMS.map((item) => item.id);
  return repos.diagnostic.createSession(profileId, itemIds);
}

export function getSession(repos: Repositories, sessionId: string): DiagnosticSession | null {
  return repos.diagnostic.getSession(sessionId);
}

export interface SubmitDiagnosticResult {
  ok: true;
  sessionId: string;
}

export interface SubmitDiagnosticError {
  ok: false;
  error: string;
}

/** A learner has one initial assessment. A lost reply or a stale tab must not replace it. */
export function submitInitialDiagnostic(
  repos: Repositories, profileId: string, answers: DiagnosticAnswerInput[],
): (SubmitDiagnosticResult & { status: "saved" | "replayed" | "conflict" }) | SubmitDiagnosticError {
  const { items } = getDiagnosticForm();
  const invalid = { ok: false, error: "答卷与当前题目不符。请核对作答后再提交。" } as const;
  if (!Array.isArray(answers) || answers.length !== items.length) return invalid;
  const byId = new Map(answers.map(answer => [answer?.itemId, answer]));
  for (const item of items) {
    const answer = byId.get(item.id);
    if (!answer || answer.dimension !== item.dimension || typeof answer.skipped !== "boolean") return invalid;
    if (answer.skipped) {
      if (answer.choiceId !== null || answer.text !== null) return invalid;
    } else if (item.type === "mcq") {
      if (answer.text !== null || !item.choices?.some(choice => choice.id === answer.choiceId)) return invalid;
    } else if (answer.choiceId !== null || typeof answer.text !== "string" || !answer.text.trim()) {
      return invalid;
    }
  }
  if (answers.every(answer => answer.skipped)) return { ok: false, error: "至少作答一题才能提交。" };

  return repos.transaction(() => {
    const previousId = repos.skillProfile.get(profileId)?.basedOnDiagnosticId;
    if (previousId) {
      const session = repos.diagnostic.getSession(previousId);
      if (!session?.completedAt || session.profileId !== profileId) {
        return { ok: false, error: "无法核对已有的初诊记录。请先保留本页作答。" };
      }
      const same = session.answers.length === answers.length && session.answers.every(saved => {
        const current = byId.get(saved.itemId);
        return current?.skipped === saved.skipped && current.choiceId === saved.choiceId && current.text === saved.text;
      });
      return { ok: true, sessionId: previousId, status: same ? "replayed" : "conflict" };
    }
    const session = startDiagnostic(repos, profileId);
    const result = submitDiagnostic(repos, { sessionId: session.id, answers });
    if (!result.ok) throw new Error(result.error);
    return { ...result, status: "saved" };
  });
}

/**
 * 诊断会话保存原始作答和完成状态。评分结论由作答重算，
 * 与学习者的当前画像一起提交。
 */
export function submitDiagnostic(
  repos: Repositories,
  input: { sessionId: string; answers: DiagnosticAnswerInput[] },
): SubmitDiagnosticResult | SubmitDiagnosticError {
  return repos.transaction(() => {
    const session = repos.diagnostic.getSession(input.sessionId);
    if (!session) {
      return { ok: false, error: "诊断会话不存在，可能已被清理。请重新开始诊断。" };
    }

    const allowed = new Set(session.itemIds);
    const validAnswers = input.answers.filter((answer) => allowed.has(answer.itemId) && findItem(answer.itemId));
    if (validAnswers.length === 0) {
      return { ok: false, error: "没有有效的作答内容。" };
    }

    const timestamp = nowISO();
    repos.diagnostic.saveAnswers(
      session.id,
      validAnswers.map((answer) => ({
        itemId: answer.itemId,
        dimension: findItem(answer.itemId)!.dimension,
        choiceId: answer.choiceId,
        text: answer.text,
        skipped: answer.skipped,
        submittedAt: timestamp,
      })),
    );

    if (!gradeSession(repos, session.id)) throw new Error("诊断评分失败。");
    return { ok: true, sessionId: session.id };
  });
}

/**
 * 从已保存的作答重新评分，同时更新会话完成状态和能力画像。
 */
export function gradeSession(repos: Repositories, sessionId: string) {
  const session = repos.diagnostic.getSession(sessionId);
  if (!session) return null;

  const outcome = scoreSession(session, nowISO());
  const profile = repos.transaction(() => {
    repos.diagnostic.completeSession(sessionId, {
      results: outcome.abilityEvidence.flatMap((r) => r.evidence),
      dimensionResults: outcome.abilityEvidence,
      weaknesses: outcome.weaknesses,
      recommendations: outcome.recommendations,
      partial: outcome.partial,
    });

    return repos.skillProfile.save(session.profileId, {
      skills: outcome.skills,
      dimensions: outcome.abilityEvidence,
      weaknesses: outcome.weaknesses,
      recommendations: outcome.recommendations,
      unassessedNotices: outcome.unassessedNotices,
      basedOnDiagnosticId: sessionId,
    });
  });

  return { ...outcome, profile };
}

function scoreSession(session: DiagnosticSession, timestamp: string) {
  // 历史会话按当时实际出现的题目核对。未提供的音频和后来新增的题均不算漏答。
  const ids = new Set(session.itemIds);
  const items = DIAGNOSTIC_ITEMS.filter((item) => ids.has(item.id));
  const byId = new Map(session.answers.map((answer) => [answer.itemId, answer]));
  const answers = items.flatMap((item) => {
    const answer = byId.get(item.id);
    if (!answer || answer.skipped || item.type === "pending_media") return [];
    const usable = item.type === "mcq"
      ? item.choices?.some((choice) => choice.id === answer.choiceId)
      : answer.text?.trim();
    return usable ? [answer] : [];
  });
  const partial = answers.length < items.filter((item) => item.type !== "pending_media").length;
  // dimensionResults 保留原任务汇总，写译只可用其作答数量。画像与排课单独使用可评估证据。
  const dimensionResults = applyVocabularyInfluence(scoreDimensions(items, answers));
  const abilityEvidence = dimensionResults.map(asDiagnosticEvidence);
  const weaknesses = deriveWeaknesses(abilityEvidence);
  const recommendations = deriveRecommendations(abilityEvidence);
  const unassessedNotices = deriveUnassessedNotices(abilityEvidence);
  const skills = toSkillStates(abilityEvidence, answers.length, timestamp);
  const review = answers.map((answer) => {
    const item = findItem(answer.itemId)!;
    const selected = item.choices?.find((choice) => choice.id === answer.choiceId);
    const expected = item.choices?.find((choice) => choice.id === item.correctChoiceId);
    return {
      id: item.id,
      dimension: item.dimension,
      prompt: item.prompt,
      passage: item.passage,
      response: selected?.label ?? answer.text!,
      expected: expected?.label,
      correct: selected && expected ? selected.id === expected.id : null,
      explanation: item.explanation,
    };
  });

  return {
    sessionId: session.id,
    dimensionResults,
    abilityEvidence,
    review,
    weaknesses,
    unassessedNotices,
    recommendations,
    skills,
    partial,
  };
}

export type DiagnosticOutcome = NonNullable<ReturnType<typeof gradeSession>>;

/**
 * 读取诊断基线。按当前规则从历史作答重算显示值，保留训练后更新的画像。
 */
export function getDiagnosticOutcome(repos: Repositories, profileId: string): DiagnosticOutcome | null {
  const profile = repos.skillProfile.get(profileId);
  if (!profile || !profile.basedOnDiagnosticId) return null;
  const session = repos.diagnostic.getSession(profile.basedOnDiagnosticId);
  if (!session || session.profileId !== profileId) return null;
  const outcome = scoreSession(session, session.completedAt ?? session.startedAt);
  return { ...outcome, profile };
}
