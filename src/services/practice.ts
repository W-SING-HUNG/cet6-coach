import { contentRepository, type ContentItem } from "@/content";
import { isReviewDeckTask, wordRecallGap } from "@/domain/review-deck";
import { countEnglishWords, describeWordCount, type TextSelfCheck } from "@/domain/text-self-check";
import type { Skill } from "@/domain/types";
import type { StudyTask } from "@/domain/models";
import type { Repositories } from "@/repositories/ports";
import { addDays, nowISO, todayISO } from "@/lib/date";
import { taskSubmissionSchema, type TaskSubmission } from "@/lib/validation";
import { applyPracticeEvidence, enqueueReviewForWrongAnswer, recordPracticeWeaknesses } from "./profile";
import { vocabularyExplanation, vocabularyRevision } from "./vocabulary-recap";
import { getTaskReviewItems, reviewItemView, reviewSummary } from "./review-deck";
import { fitAfterOverrun } from "./plan";
import { isReadingTargetRef, projectReadingTask } from "./reading-plan";

/**
 * 训练任务执行服务。
 *
 * 这是产品闭环里最关键的一段：开始 → 作答 → 提交 → 反馈 → 落库 → 画像更新。
 * 所有动作都在服务端完成，Server Action 只做一层薄封装。
 */

export interface SubmissionFeedback {
  taskId: string;
  /** 只有 totalCount > 0 的客观题才有正确率。自查练习和复习没有成绩。 */
  score: number;
  selfCheck?: TextSelfCheck;
  unanswered?: number;
  correctCount: number;
  totalCount: number;
  summary: string;
  details: Array<{ questionId: string; prompt: string; correct: boolean; correctAnswer: string; explanation: string }>;
  errorTags: string[];
  /** 由谁给出的反馈。UI 必须如实展示。 */
  gradedBy: "local-rubric" | "self-reported";
  disclaimer: string | null;
  reviewItemsCreated: number;
  newWeaknesses: string[];
  durationMinutes: number;
}

export interface TaskDetail {
  task: StudyTask;
  content: ContentItem | null;
  /** 内容缺失时给出可读原因，UI 显示正式 pending/error 状态 */
  unavailableReason: string | null;
}

export function getTaskDetail(repos: Repositories, taskId: string): TaskDetail | null {
  const task = repos.plan.getTask(taskId);
  if (!task) return null;

  if (!task.contentRef) {
    return { task, content: null, unavailableReason: null };
  }
  if (task.contentRef.contentType === "review_deck" || task.contentRef.contentType === "reading_retest" ||
      task.contentRef.contentType === "guided_drill") {
    return { task, content: null, unavailableReason: null };
  }
  /**
   * 真实真题阅读大题不属于内容库，因此这里**刻意不查内容库** ——
   * 查了必然为 null，而那个 null 会被下游解释成"内容失效"，
   * 那是错误的原因。它的可用性与跳转由 `reading-plan` 解析。
   */
  if (isReadingTargetRef(task.contentRef.contentType)) {
    return { task, content: null, unavailableReason: null };
  }
  const content = contentRepository.getItem(task.contentRef.contentType, task.contentRef.contentId);
  return {
    task,
    content,
    unavailableReason:
      content === null ? "该任务引用的内容在内容库中不存在。可能是内容已更新，请让计划重新生成。" : null,
  };
}

export type SubmitTaskResult =
  | { ok: true; feedback: SubmissionFeedback }
  | { ok: false; error: string };

export { getTaskReviewItems };

function submitReviewDeck(
  repos: Repositories, profileId: string, task: StudyTask, input: TaskSubmission,
): SubmitTaskResult {
  return repos.transaction(() => {
    if (task.status === "skipped") return { ok: false, error: "这项复习已顺延。请返回今日计划。" };
    const date = todayISO();
    const items = getTaskReviewItems(repos, profileId, task, date);
    const selected = [...new Set(input.reviewedItemIds)];
    if (selected.length === 0) return { ok: false, error: "请先勾选已经复习的项目。" };
    const itemIds = new Set(items.map((item) => item.id));
    if (selected.some((id) => !itemIds.has(id))) {
      return { ok: false, error: "本次复习清单已变化，请刷新后查看还可以复习的项目。" };
    }

    // A check alone (including older clients) never advances a word to a longer interval.
    const gaps = new Map(selected.map(id => [id, 1]));
    const attempts = input.recallWords ?? [];
    const words = new Map(attempts.map(attempt => [attempt.id, attempt]));
    if (words.size !== attempts.length || attempts.some(attempt => !gaps.has(attempt.id))) {
      return { ok: false, error: "填词与本次核对的项目不符，请检查后再保存。" };
    }
    for (const item of items) {
      const attempt = words.get(item.id);
      if (!attempt) continue;
      const view = reviewItemView(item);
      if (!("check" in view) || item.dueOn !== attempt.dueOn) {
        return { ok: false, error: "这道词汇题已更新，请重新打开复习。" };
      }
      gaps.set(item.id, wordRecallGap(attempt.word, view.check));
    }
    const submittedAt = nowISO();
    if (!repos.plan.completeTask(task.id, submittedAt)) {
      return { ok: false, error: "本次复习已经保存。请返回今日计划。" };
    }
    for (const [id, gap] of gaps) repos.review.markReviewed(id, date, addDays(date, gap));

    const summary = reviewSummary(date, items.length, [...gaps.values()], words.size > 0);
    const durationMinutes = input.elapsedMinutes ?? task.estimatedMinutes;
    // The checklist records review activity. Score and correctness stay empty for self-reports.
    repos.records.saveSession({
      profileId,
      taskId: task.id,
      kind: "review",
      skill: task.skill,
      startedAt: submittedAt,
      finishedAt: submittedAt,
      durationMinutes,
      correctCount: 0,
      totalCount: 0,
      score: 0,
      feedbackSummary: summary,
    });

    if (durationMinutes > task.estimatedMinutes) fitAfterOverrun(repos, profileId, task.planId);
    return {
      ok: true,
      feedback: {
        taskId: task.id,
        score: 0,
        correctCount: 0,
        totalCount: 0,
        summary,
        details: [],
        errorTags: [],
        gradedBy: "self-reported",
        disclaimer: null,
        reviewItemsCreated: 0,
        newWeaknesses: [],
        durationMinutes,
      },
    };
  });
}

export type LegacyReadingRedirect = { kind: "redirect"; href: string };
export type LegacyReadingBlocked = { kind: "blocked"; reason: string };
export type LegacyReadingResolution = LegacyReadingRedirect | LegacyReadingBlocked | { kind: "none" };

/**
 * 旧执行器（`/practice/[taskId]`）对**阅读类任务**的处置。
 *
 * ── 为什么这里必须有一个显式出口，而不是让页面自己处理 ──
 *
 * 收敛之后，新生成的阅读训练任务都直接把学习者送进 Expert Training
 * 工作面。但**历史计划行仍然存在**：一条更早生成、到今天还没做完的
 * 合成阅读任务，它的 `contentRef` 仍然指着 `practice-library.ts` 的篇章，
 * 而它仍然会出现在 Today 的「补做」区里。点进 `/practice/[taskId]` 时若不拦，
 * 学习者就会重新落回那条已经被产品决定淘汰的路径上。
 *
 * ── 它与 Today 用的是同一个投影 ──
 *
 * 判断"这条阅读任务该去哪"只有一份实现（`projectReadingTask`）：
 * Today 用它把历史任务渲染成**真话**（真实卷次与大题），
 * 这里用它决定把请求送到哪里。两处共用意味着
 * "Today 说会去哪"与"点下去真的去哪"在原理上不可能不一致。
 *
 * 非阅读任务一律返回 `none`，旧执行器照常工作。
 */
export function resolveLegacyReadingTask(
  repos: Repositories,
  profileId: string,
  task: StudyTask,
): LegacyReadingResolution {
  const projection = projectReadingTask(repos, profileId, task);

  if (projection.kind === "not_reading") return { kind: "none" };

  /*
   * **历史已完成的合成阅读任务**：它是一件历史事实，**不得**被重定向进
   * Expert Training —— 那会让学习者以为当时做的是一份真题。
   * 交给旧执行器按"这个任务已经完成了"如实呈现（`none` = 不拦截）。
   */
  if (projection.kind === "historical_completed") return { kind: "none" };

  if (projection.kind === "converged") return { kind: "redirect", href: projection.href };

  return {
    kind: "blocked",
    reason: "这条旧练习没有对应的真题。" + projection.reason,
  };
}

export async function submitTask(
  repos: Repositories,
  profileId: string,
  raw: Partial<TaskSubmission> & { taskId: string },
): Promise<SubmitTaskResult> {
  const parsed = taskSubmissionSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "提交内容无效" };
  }
  const input = parsed.data;

  const task = repos.plan.getTask(input.taskId);
  const plan = task && repos.plan.getPlanById(task.planId);
  if (!task || !plan || plan.profileId !== profileId) {
    return { ok: false, error: "任务不存在。请返回今日计划重新进入。" };
  }
  if (task.status === "in_progress" && !plan.availableMinutes) {
    return { ok: false, error: "这项练习已暂停，请先回到今日计划恢复学习时间。" };
  }
  if (task.status === "completed") {
    return { ok: false, error: "这个任务已经完成了。" };
  }
  if (task.kind === "guided_drill" || task.contentRef?.contentType === "guided_drill") {
    return { ok: false, error: "请从今日计划打开自备材料的训练，按页面指引记录实际练习。" };
  }
  if (task.contentRef?.contentType === "reading_retest") {
    return { ok: false, error: "请从今日计划打开阅读错题复做，逐题提交答案。" };
  }
  if (isReviewDeckTask(task)) return submitReviewDeck(repos, profileId, task, input);

  const detail = getTaskDetail(repos, task.id);
  if (!detail) {
    return { ok: false, error: "任务不存在。请返回 Today 重新进入。" };
  }
  if (detail.unavailableReason) {
    return { ok: false, error: detail.unavailableReason };
  }

  const startedAt = nowISO();
  const content = detail.content;

  const listeningUnavailable =
    content?.type === "listening_pending" ||
    (task.kind === "listening_comprehension" && content === null);
  if (listeningUnavailable) {
    return {
      ok: false,
      error:
        "这条练习没有配套的音频素材，无法在线提交。请在「练习」查看听力练习准备。",
    };
  }

  const graded = gradeTaskContent(content, input);
  if ("error" in graded) return { ok: false, error: graded.error };

  const finishedAt = nowISO();
  const correctCount = graded.details.filter((d) => d.correct).length;

  // 评分期间可能已有另一次提交完成任务。用数据库条件更新取得写入资格，
  // 并和记录、画像、复习写入一起提交；任一步失败后仍可重试。
  const outcome = repos.transaction(() => {
    if (!repos.plan.completeTask(task.id, finishedAt)) return null;

    repos.records.saveSession({
      profileId,
      taskId: task.id,
      kind: task.kind,
      skill: task.skill,
      startedAt,
      finishedAt,
      durationMinutes: input.elapsedMinutes ?? task.estimatedMinutes,
      correctCount,
      totalCount: graded.details.length,
      score: graded.score,
      feedbackSummary: graded.summary,
    });

    if (input.elapsedMinutes && input.elapsedMinutes > task.estimatedMinutes) {
      fitAfterOverrun(repos, profileId, task.planId);
    }
    // 写译仅记录练习和用时。没有客观题就不写答题、能力或复习证据。
    if (!graded.details.length) return { newWeaknesses: [], reviewItemsCreated: 0 };

    const revision = content?.type === "vocabulary_set" ? vocabularyRevision(content) : null;
    const choices = new Map(input.answers.map(answer => [answer.questionId, answer.choiceId]));
    repos.records.saveAttempts(
      graded.details.map((detail) => ({
        profileId,
        taskId: task.id,
        contentItemId: revision ? `${revision}:${detail.questionId}` : content?.id ?? task.contentRef?.contentId ?? task.id,
        answerText: null,
        choiceId: revision ? choices.get(detail.questionId) ?? null : null,
        correct: detail.correct,
        score: detail.correct ? 1 : 0,
        feedback: detail.explanation,
        errorTags: detail.correct ? [] : [detail.errorTag].filter(Boolean),
        createdAt: finishedAt,
      })),
    );

    // 画像更新：训练证据回写
    applyPracticeEvidence(repos, profileId, [
      { skill: task.skill, correct: correctCount, total: graded.details.length },
    ]);

    // 错因 → 弱点 → 后续训练权重
    const addedWeaknesses = recordPracticeWeaknesses(repos, profileId, task.skill, graded.errorTags);

    // 错答 → 复习队列
    let created = 0;
    for (const wrong of graded.details.filter((d) => !d.correct)) {
      enqueueReviewForWrongAnswer(repos, {
        profileId,
        contentItemId: `${content?.id ?? task.id}:${wrong.questionId}`,
        contentRef: task.contentRef,
        skill: task.skill,
        prompt: wrong.prompt.slice(0, 80),
      });
      created += 1;
    }

    return { newWeaknesses: addedWeaknesses, reviewItemsCreated: created };
  });

  if (!outcome) {
    return { ok: false, error: "这个任务已经完成或已不在当前计划中。请返回 Today 查看。" };
  }
  const { newWeaknesses, reviewItemsCreated } = outcome;

  return {
    ok: true,
    feedback: {
      taskId: task.id,
      // 旧调用方读取此字段核对参考译文是否逐字一致。这个标记不写库、不用于评分。
      score: graded.selfCheck?.kind === "translation" ? Number(graded.selfCheck.identical) : graded.score,
      selfCheck: graded.selfCheck,
      unanswered: graded.unanswered,
      correctCount,
      totalCount: graded.details.length,
      summary: graded.summary,
      details: graded.details,
      errorTags: graded.errorTags,
      gradedBy: graded.gradedBy,
      disclaimer: graded.disclaimer,
      reviewItemsCreated,
      newWeaknesses: newWeaknesses.map((w) => w.label),
      durationMinutes: input.elapsedMinutes ?? task.estimatedMinutes,
    },
  };
}

interface GradedDetail {
  questionId: string;
  prompt: string;
  correct: boolean;
  correctAnswer: string;
  explanation: string;
  errorTag: string;
}

interface GradedTask {
  score: number;
  summary: string;
  details: GradedDetail[];
  errorTags: string[];
  selfCheck?: TextSelfCheck;
  unanswered?: number;
  gradedBy: "local-rubric";
  disclaimer: string | null;
}

function gradeTaskContent(
  content: ContentItem | null,
  input: TaskSubmission,
): GradedTask | { error: string } {
  if (content?.type === "vocabulary_set") {
    const choices = new Map(input.answers.map((answer) => [answer.questionId, answer.choiceId]));
    if (choices.size !== input.answers.length || input.answers.some(({ questionId, choiceId }) => {
      const entry = content.entries.find((item) => item.id === questionId);
      return !entry || (choiceId !== null && !entry.choices.some((option) => option.id === choiceId));
    })) {
      return { error: "题目或选项与本次练习不一致，请刷新后核对。" };
    }
    const details: GradedDetail[] = content.entries.flatMap((entry) => {
      const choice = choices.get(entry.id);
      if (choice == null) return [];
      return [{
        questionId: entry.id,
        prompt: entry.sentence,
        correct: choice === entry.correctChoiceId,
        correctAnswer: entry.choices.find((c) => c.id === entry.correctChoiceId)?.label ?? entry.correctChoiceId,
        explanation: vocabularyExplanation(entry),
        errorTag: entry.errorTag,
      }];
    });
    if (!details.length) return { error: "请至少完成一道词汇题再提交。" };
    const correct = details.filter((detail) => detail.correct).length;
    const unanswered = content.entries.length - details.length;
    return {
      score: correct / details.length,
      summary: `实际作答 ${details.length} 题，答对 ${correct} 题。` +
        (unanswered ? `另有 ${unanswered} 题未作答，未计分，也未加入错题。` : ""),
      details, unanswered,
      errorTags: details.filter((d) => !d.correct).map((d) => d.errorTag),
      gradedBy: "local-rubric", disclaimer: null,
    };
  }

  if (content?.type !== "translation_prompt" && content?.type !== "writing_prompt") {
    return { error: "本页无法核对这项任务，请返回今日计划，从对应的练习入口作答。" };
  }
  const words = countEnglishWords(input.writing);
  if (!words) return { error: "请写下你的英文作答再提交。" };
  const common = {
    // 数据库要求数值占位，totalCount 为 0 表示没有可自动评分的题目。
    score: 0, details: [], errorTags: [], gradedBy: "local-rubric" as const,
    disclaimer: "本地规则评分仅用于客观题。写译请对照示例自查，再根据批改意见修改。",
  };
  if (content.type === "translation_prompt") {
    const identical = input.writing.trim() === content.referenceTranslation.trim();
    return {
      ...common,
      selfCheck: {
        kind: "translation", words, source: content.sourceText, points: content.keyPoints,
        reference: content.referenceTranslation, identical,
      },
      summary: `译文约 ${words} 词。` + (identical
        ? "与参考译文逐字一致。换一段没看过的原文，独立翻译后再请人核对。"
        : "参考译文只是一种写法。先按原文分句，逐一核对人物、动作、范围和逻辑关系，再遮住参考译文重译最难的一句。"),
    };
  }
  return {
    ...common,
    selfCheck: { kind: "writing", words, source: content.prompt, points: content.rubricPoints },
    summary: describeWordCount(words, content.minWords, content.maxWords) +
      "先找出回应题意的句子，再核对每个理由是否有具体事例支持。选一处论证最弱的地方，补充细节后再读一遍。",
  };
}

export function skillOfTask(repos: Repositories, taskId: string): Skill | null {
  return repos.plan.getTask(taskId)?.skill ?? null;
}
