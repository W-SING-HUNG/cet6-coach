import { diffDays, isWeekendISO } from "@/lib/date";
import type { Recommendation, ReviewItem, SkillProfile, StudyTask, TaskContentRef } from "./models";
import { REVIEW_MINUTES_PER_ITEM, scheduledReviewDeckRef } from "./review-deck";
import {
  PRIORITY_ORDER,
  SKILL_LABELS,
  SKILL_WEIGHTS,
  type ISODate,
  type Skill,
  type TaskContentType,
  type TaskKind,
  type TaskPriority,
} from "./types";


/**
 * 从内容目录取素材的接口。由 service 层从内容库构造，planner 本身不依赖内容库。
 *
 * `label` 与 `priorityRank` 是给**真实真题阅读目标**（`reading_target`）用的：
 * 前者的 id 是一个编码引用，本身不可读；后者表达"继续未完成的训练优先于
 * 开始新的"。两者都是可选，因此既有内容库素材的构造方式完全不受影响。
 */
export interface ContentOption {
  id: string;
  type: TaskContentType;
  minutes: number;
  /** 可读的素材名（目前只有 `reading_target` 需要：它的 id 是编码引用）。 */
  label?: string;
  /**
   * 候选间的优先序：数值小者优先。
   *
   * 缺省视为最不优先。**它会压过同模块内的日期轮换** ——
   * 轮换的目的是让"同一优先级里的材料跨天变化"，而不是让一条
   * 已完成的材料盖过未完成的材料。
   */
  priorityRank?: number;
  /**
   * 为什么排这一条（由 service 层构造，planner 只负责拼接）。
   *
   * 存在这个字段，是因为"为什么是这份真题"只有 service 层知道 ——
   * 它掌握着"这份卷子练到哪了""它属于训练池还是模考保留"这些事实，
   * 而 planner 对内容一无所知（这是它可被穷举测试的前提）。
   */
  rationaleNote?: string;
}

export type ContentCatalog = Partial<Record<Skill, ContentOption[]>>;

export interface PlannerInput {
  today: ISODate;
  examDate: ISODate | null;
  targetScore: number;
  availableMinutes: number;
  /** 今日重排时，用完整日预算计算复习限额，再扣掉已完成的份额。 */
  totalDailyMinutes?: number;
  completedReviewMinutes?: number;
  profile: SkillProfile | null;
  dueReviewItems: ReviewItem[];
  /** 可复做且已到期的真题阅读错题，按服务层给出的顺序分配。 */
  readingRetestIds?: readonly string[];
  /** 之前安排了但未完成的核心任务，需要补做 */
  outstandingTasks: Array<StudyTask & { projectedContentId?: string }>;
  /** 最近 7 天已完成任务所属模块，用于轮换 */
  recentCompletedSkills: Skill[];
  /**
   * 当前真正可执行的模块。听力占卷面 35%，但 Phase 1 没有音频素材；
   * 不告知这一点，planner 每天都会排一个永远点不开的听力任务。
   */
  executableSkills?: Skill[];
  /** 各模块可用的内容素材。缺失即视为该模块没有可执行内容。 */
  contentCatalog?: ContentCatalog;
}

export interface PlannedTask {
  kind: TaskKind;
  skill: Skill;
  priority: TaskPriority;
  title: string;
  rationale: string;
  estimatedMinutes: number;
  contentRef: TaskContentRef | null;
  /** 复习任务需要携带队列大小 */
  reviewItemCount?: number;
}

export interface PlannerOutput {
  tasks: PlannedTask[];
  plannedMinutes: number;
  deferredMinutes: number;
  notes: string[];
  warnings: string[];
}

/** 低于这个时长不值得安排。 */
export const MIN_TASK_MINUTES = 5;
/** 时间紧张时切换到短日模式的阈值。 */
const SHORT_DAY_THRESHOLD = 30;
/** 单个模块一天最多安排几项内容，避免 Today 被同一模块刷屏。 */
const MAX_BLOCKS_PER_SKILL = 2;
/** 复习任务的最长时长，防止复习吞掉一天。 */
const MAX_REVIEW_MINUTES = 15;
/** 长时间中断后，分天捡回已安排的练习。 */
const MAX_CARRYOVER_BLOCKS = 2;

export function daysUntil(today: ISODate, examDate: ISODate): number {
  // 复用 lib/date 的时区无关实现：纯日期差的语义必须与"今天"的本地时区定义分离，
  // 否则同一对日期在不同机器时区会得出相差 1 天的结果。
  return diffDays(today, examDate);
}

export function isWeekend(date: ISODate): boolean {
  return isWeekendISO(date);
}

/**
 * 依据能力画像决定各模块的训练分钟预算。
 *
 * 若传入 executableSkills，被排除模块的预算按比例转给可执行模块，
 * 保证"计划里的每一项都真的能开始"，且可训练总量不因缺素材而缩水。
 */
export function allocateMinutes(
  totalMinutes: number,
  recommendations: Recommendation[] | null,
  executableSkills?: Skill[],
): Record<Skill, number> {
  const budget = { listening: 0, reading: 0, writing: 0, translation: 0 } as Record<Skill, number>;
  const allSkills = Object.keys(SKILL_WEIGHTS) as Skill[];
  const executable = executableSkills && executableSkills.length > 0 ? executableSkills : allSkills;

  const weights = new Map<Skill, number>();
  if (recommendations && recommendations.length > 0) {
    for (const rec of recommendations) weights.set(rec.skill, rec.weight);
  } else {
    for (const skill of allSkills) weights.set(skill, SKILL_WEIGHTS[skill]);
  }

  // 只保留可执行模块的权重，并按比例放大回原始总和
  const executableWeight = executable.reduce((sum, skill) => sum + (weights.get(skill) ?? 0), 0);
  const totalWeight = [...weights.values()].reduce((a, b) => a + b, 0) || 1;
  const scale = executableWeight > 0 ? totalWeight / executableWeight : 0;

  for (const skill of allSkills) {
    if (!executable.includes(skill)) continue;
    budget[skill] = Math.round((weights.get(skill) ?? 0) * scale * totalMinutes);
  }

  // 四舍五入的差额补给权重最高的可执行模块
  const allocated = executable.reduce((sum, skill) => sum + budget[skill], 0);
  const drift = totalMinutes - allocated;
  if (drift !== 0 && executable.length > 0) {
    const heaviest = [...executable].sort((a, b) => (weights.get(b) ?? 0) - (weights.get(a) ?? 0))[0];
    budget[heaviest] = Math.max(0, budget[heaviest] + drift);
  }

  return budget;
}

/**
 * 每个模块用于"技能训练"的主题材类型。
 *
 * 为什么需要这个映射：阅读模块的候选里同时有阅读题和词汇组，
 * 但两者是不同的训练活动 —— 词汇组属于可选的加分项，不该占用阅读预算，
 * 否则"词汇巩固"这个可选槽位永远拿不到素材（阅读块会先把它消耗掉）。
 */
const PRIMARY_CONTENT_TYPE: Record<Skill, TaskContentType> = {
  /**
   * 阅读的主题材是**真实真题的阅读大题**，不是内容库里的合成篇章。
   *
   * 这条是本次收敛的核心：在它改成 `reading_target` 之前，planner 会把
   * `practice-library.ts` 的合成阅读篇章排进 Today，学习者点进去落在旧执行器里，
   * 走旧的 Phase-1 闭环。产品规则要求面向学习者的阅读训练只有一条路径
   * （真实真题 → Expert Training → Expert 台账），因此目录侧必须切断这条来源。
   */
  reading: "reading_target",
  writing: "writing_prompt",
  translation: "translation_prompt",
  listening: "listening_pending",
};

interface SelectedBlock {
  skill: Skill;
  option: ContentOption;
}

function selectBlocksByDeficit(
  available: number,
  targets: Record<Skill, number>,
  catalog: ContentCatalog,
  executable: Skill[],
  daySeed: number,
): SelectedBlock[] {
  // 只保留主题材、且单项放得进今天时间的候选
  const pools = new Map<Skill, ContentOption[]>();
  for (const skill of executable) {
    const primaryType = PRIMARY_CONTENT_TYPE[skill];
    const options = (catalog[skill] ?? []).filter(
      (option) => option.type === primaryType && option.minutes <= available,
    );
    if (options.length === 0) continue;
    // 候选顺序 = 显式优先序 → 同序内按日期种子确定性轮换。
    //
    // 为什么要分两步而不是"整体按种子轮换"：真实真题阅读用它表达
    // "继续没做完的训练优先于开始一份新的"。若把优先序和轮换混在一起，
    // 一个未完成的大题会在某些日期被轮换到已练过的大题之后 ——
    // 那正是这条优先序要防的事。分组后组内轮换，两个意图互不干扰。
    const sorted = [...options].sort((a, b) => {
      const rank =
        (a.priorityRank ?? Number.MAX_SAFE_INTEGER) - (b.priorityRank ?? Number.MAX_SAFE_INTEGER);
      return rank !== 0 ? rank : a.id.localeCompare(b.id);
    });
    const buckets = new Map<number, ContentOption[]>();
    for (const option of sorted) {
      const rank = option.priorityRank ?? Number.MAX_SAFE_INTEGER;
      const bucket = buckets.get(rank) ?? [];
      bucket.push(option);
      buckets.set(rank, bucket);
    }
    const rotated = [...buckets.entries()]
      .sort((a, b) => a[0] - b[0])
      .flatMap(([, bucket]) => {
        const offset = daySeed % bucket.length;
        return bucket.map((_, i) => bucket[(offset + i) % bucket.length]);
      });
    pools.set(skill, rotated);
  }

  // 稳定顺序：目标高的优先，相同则按模块名，保证输出确定
  const ordered = [...pools.keys()].sort((a, b) => {
    const diff = (targets[b] ?? 0) - (targets[a] ?? 0);
    return diff !== 0 ? diff : a.localeCompare(b);
  });

  const allocated = new Map<Skill, number>();
  const counts = new Map<Skill, number>();
  const usedIds = new Set<string>();
  const chosen: SelectedBlock[] = [];
  let remaining = available;

  for (;;) {
    let bestSkill: Skill | null = null;
    let bestDeficit = Number.NEGATIVE_INFINITY;
    let bestOption: ContentOption | null = null;

    for (const skill of ordered) {
      if ((counts.get(skill) ?? 0) >= MAX_BLOCKS_PER_SKILL) continue;
      const option = pools.get(skill)!.find(
        (candidate) => !usedIds.has(candidate.id) && candidate.minutes <= remaining,
      );
      if (!option) continue;
      const deficit = (targets[skill] ?? 0) - (allocated.get(skill) ?? 0);
      if (deficit > bestDeficit) {
        bestDeficit = deficit;
        bestSkill = skill;
        bestOption = option;
      }
    }

    if (bestSkill === null || bestOption === null) break;
    // 所有模块都已达标就不再继续塞内容，避免为填满时间而安排低价值训练
    if (bestDeficit <= 0 && chosen.length > 0) break;

    chosen.push({ skill: bestSkill, option: bestOption });
    usedIds.add(bestOption.id);
    allocated.set(bestSkill, (allocated.get(bestSkill) ?? 0) + bestOption.minutes);
    counts.set(bestSkill, (counts.get(bestSkill) ?? 0) + 1);
    remaining -= bestOption.minutes;
  }

  return chosen;
}

function shortestPrimaryMinutes(
  catalog: ContentCatalog,
  executable: Skill[],
  budget: number,
  excludeIds?: ReadonlySet<string>,
): number {
  let shortest = Infinity;
  for (const skill of executable) {
    for (const option of catalog[skill] ?? []) {
      if (option.type === PRIMARY_CONTENT_TYPE[skill] && option.minutes <= budget && !excludeIds?.has(option.id)) {
        shortest = Math.min(shortest, option.minutes);
      }
    }
  }
  return Number.isFinite(shortest) ? shortest : 0;
}

/**
 * 先分出一小段给到期复做，再分配补做与练习。预算允许时，
 * 至少留出一项当天能完成的练习，让积压的数量不决定整个学习日。
 */
export function planDay(input: PlannerInput): PlannerOutput {
  const warnings: string[] = [];
  const notes: string[] = [];
  const remaining = input.examDate === null ? null : daysUntil(input.today, input.examDate);
  const available = Math.max(0, input.availableMinutes);

  if (remaining === null || remaining < 0) {
    notes.push("长期备考 · 待确认下次考试日期。");
    if (remaining !== null) warnings.push("原定考试日期已过。确定下次日期后，可在设置中更新。");
  } else {
    notes.push(`距考试 ${remaining} 天。`);
  }
  if (available === 0) {
    warnings.push("今天安排休息。");
    return { tasks: [], plannedMinutes: 0, deferredMinutes: 0, notes, warnings };
  }

  const allSkills = Object.keys(SKILL_WEIGHTS) as Skill[];
  const executable =
    input.executableSkills && input.executableSkills.length > 0 ? input.executableSkills : allSkills;
  const excluded = allSkills.filter((skill) => !executable.includes(skill));
  const catalog: ContentCatalog = input.contentCatalog ?? {};

  if (excluded.length > 0) {
    notes.push(
      `${excluded.map((s) => SKILL_LABELS[s]).join("、")}当前没有可执行的内容素材，` +
        `相应时间已转给可训练的模块，而不是排成点不开的任务。`,
    );
  }

  const candidates: PlannedTask[] = [];
  /** 显式排序阶梯：复习 → 补做 → 技能训练 → 加分项。同一个阶梯内按时长降序。 */
  const tiers = new Map<PlannedTask, number>();
  const push = (task: PlannedTask, tier: number) => {
    candidates.push(task);
    tiers.set(task, tier);
  };
  const usedContentIds = new Set<string>();

  const shortDay = available <= SHORT_DAY_THRESHOLD;
  const minPracticeWithReview = shortestPrimaryMinutes(catalog, executable, available - MIN_TASK_MINUTES);
  const readingRetestIds = [...new Set(input.readingRetestIds ?? [])];
  const legacyItems = [...new Map(input.dueReviewItems.map((item) => [item.id, item])).values()];
  // 一道错题可在短日独立完成。40% 是可调整的预算策略，留出练新题的机会。
  const totalReviewAllowance = Math.min(
    MAX_REVIEW_MINUTES,
    Math.max(MIN_TASK_MINUTES, Math.floor((input.totalDailyMinutes ?? available) * 0.4)),
  );
  const reviewLimit = Math.min(
    available - minPracticeWithReview,
    Math.max(0, totalReviewAllowance - (input.completedReviewMinutes ?? 0)),
  );
  // 两组都到期、时间也够时，各留一题的机会，避免持续积压压住另一组。
  const readingLimit = legacyItems.length > 0 && reviewLimit >= 2 * MIN_TASK_MINUTES
    ? reviewLimit - MIN_TASK_MINUTES
    : reviewLimit;
  let reviewMinutes = 0;
  if (readingLimit >= MIN_TASK_MINUTES && readingRetestIds.length > 0) {
    const ids = readingRetestIds.slice(0, Math.floor(readingLimit / REVIEW_MINUTES_PER_ITEM));
    reviewMinutes = Math.max(MIN_TASK_MINUTES, ids.length * REVIEW_MINUTES_PER_ITEM);
    push({
      kind: "review",
      skill: "reading",
      priority: "core",
      title: `复做阅读错题（${ids.length} 题）`,
      rationale: "先独立重做，再核对答案和依据。做完这组题后回到今日计划。",
      estimatedMinutes: reviewMinutes,
      contentRef: { contentType: "reading_retest", contentId: JSON.stringify(ids) },
      reviewItemCount: ids.length,
    }, 0);
  }

  const legacyLimit = reviewLimit - reviewMinutes;
  let deferred = 0;
  if (legacyLimit >= MIN_TASK_MINUTES && legacyItems.length > 0) {
    const items = legacyItems.slice(0, Math.floor(legacyLimit / REVIEW_MINUTES_PER_ITEM));
    const minutes = Math.max(MIN_TASK_MINUTES, items.length * REVIEW_MINUTES_PER_ITEM);
    push({
      kind: "review",
      skill: items[0].skill,
      priority: "core",
      title: `复习待巩固内容（${items.length} 项）`,
      rationale: "先试着从记忆中作答，再核对有疑问的部分。",
      estimatedMinutes: minutes,
      contentRef: scheduledReviewDeckRef(items.map((item) => item.id)),
      reviewItemCount: items.length,
    }, 1);
    reviewMinutes += minutes;
  }

  // 复习由各自到期队列重新分配，昨天的计划引用不再视为一项待补做。
  const outstanding = input.outstandingTasks.filter((task) => task.kind !== "review");
  const outstandingIds = new Set(outstanding.flatMap((task) => {
    const id = task.projectedContentId ?? task.contentRef?.contentId;
    return id ? [id] : [];
  }));
  const practiceBudget = available - reviewMinutes;
  const minimumNewPractice = shortestPrimaryMinutes(catalog, executable, practiceBudget, outstandingIds);
  let carryoverMinutes = 0;
  let carryoverBlocks = 0;
  for (const task of outstanding) {
    const id = task.projectedContentId ?? task.contentRef?.contentId;
    if (id && usedContentIds.has(id)) continue;
    if (task.estimatedMinutes > 0 && (
      carryoverBlocks >= MAX_CARRYOVER_BLOCKS ||
      carryoverMinutes + task.estimatedMinutes > practiceBudget - minimumNewPractice
    )) {
      deferred += task.estimatedMinutes;
      continue;
    }
    push({
      kind: task.kind,
      skill: task.skill,
      priority: "core",
      title: task.title.startsWith("补做：") ? task.title : `补做：${task.title}`,
      rationale: "接着做之前安排的练习，今天的补做量按可用时间调整。",
      estimatedMinutes: task.estimatedMinutes,
      contentRef: task.contentRef,
    }, 2);
    if (id) usedContentIds.add(id);
    carryoverMinutes += task.estimatedMinutes;
    if (task.estimatedMinutes > 0) carryoverBlocks++;
  }

  // 3) 技能训练：按"缺口最大者优先"挑选内容
  const newPracticeBudget = practiceBudget - carryoverMinutes;
  const targets = allocateMinutes(newPracticeBudget, input.profile?.recommendations ?? null, input.executableSkills);
  const evidenceBacked = (input.profile?.recommendations?.length ?? 0) > 0;
  const baseRationale = evidenceBacked
    ? "按可用时间、材料和当前训练建议安排。"
    : "还没有诊断结果，先按 CET-6 官方分值权重建立基线。";
  const daySeed = Number(input.today.replace(/-/g, ""));

  // 已经排进补做任务的素材不再重复安排
  const forSelection: ContentCatalog = {};
  for (const skill of executable) {
    forSelection[skill] = (catalog[skill] ?? []).filter((option) => !usedContentIds.has(option.id));
  }

  const blocks = selectBlocksByDeficit(newPracticeBudget, targets, forSelection, executable, daySeed);
  const skippedForTime: string[] = [];

  for (const skill of executable) {
    if (blocks.some((b) => b.skill === skill)) continue;
    const options = (catalog[skill] ?? []).filter((o) => o.type === PRIMARY_CONTENT_TYPE[skill]);
    if (options.length === 0) {
      continue;
    }
    const shortest = [...options].sort((a, b) => a.minutes - b.minutes)[0];
    if (shortest.minutes > available) {
      skippedForTime.push(`${SKILL_LABELS[skill]}（单项需要 ${shortest.minutes} 分钟）`);
    }
  }

  for (const [position, block] of blocks.entries()) {
    const rec = input.profile?.recommendations?.find((r) => r.skill === block.skill);
    const priority: TaskPriority = shortDay && position === 0 ? "core"
      : rec?.priority ?? (SKILL_WEIGHTS[block.skill] >= 0.35 ? "core" : "recommended");
    const repeatedRecently = input.recentCompletedSkills.includes(block.skill);
    const index = blocks.filter((b) => b.skill === block.skill).indexOf(block);

    push(
      {
        kind: kindForContent(block.option.type, block.skill),
        skill: block.skill,
        priority,
        title: titleForContent(block.option, block.skill, index),
        rationale:
          `${baseRationale}${rec ? ` ${rec.reason}` : ""}` +
          `${repeatedRecently && index === 0 ? " 试着用上近几天总结的做题方法。" : ""}` +
          `${block.option.rationaleNote ? ` ${block.option.rationaleNote}` : ""}`,
        estimatedMinutes: block.option.minutes,
        contentRef: { contentType: block.option.type, contentId: block.option.id },
      },
      3,
    );
  }

  if (skippedForTime.length > 0) {
    warnings.push(
      `今天时间不够，以下内容未安排：${skippedForTime.join("、")}。增加可用时间后可以重新安排。`,
    );
  }

  // 保证至少有一个 core 任务：短日必须至少有一件可以开始的事
  if (candidates.length > 0 && !candidates.some((c) => c.priority === "core")) {
    candidates[0] = {
      ...candidates[0],
      priority: "core",
      rationale: `${candidates[0].rationale} 今天时间有限，这是最优先的一项。`,
    };
  }

  // 短日保留预算内的核心项，其中包含选出的首项练习。
  if (shortDay) {
    const coreOnly = candidates.filter((c) => c.priority === "core");
    candidates.length = 0;
    candidates.push(...coreOnly);
  }

  // 4) 可选加分项：仅在时间有富余时
  const reserved = candidates.reduce((sum, c) => sum + c.estimatedMinutes, 0);
  const slack = available - reserved;
  if (slack >= 10 && available > 60) {
    // 词汇素材已可能被当作阅读内容排进去，因此这里按类型从整个目录里找，
    // 而不是只看 catalog.reading —— 否则词汇加分项永远拿不到名额。
    const vocab = Object.values(catalog)
      .flat()
      .find(
        (option) =>
          option.type === "vocabulary_set" &&
          option.minutes <= slack &&
          !usedContentIds.has(option.id),
      );
    if (vocab) {
      usedContentIds.add(vocab.id);
      push(
        {
          kind: "vocabulary_recall",
          skill: "reading",
          priority: "optional",
          title: `词汇巩固：${vocab.minutes} 分钟`,
          rationale: "今天的核心任务已排完且仍有富余时间，加一轮词汇巩固。时间不够时可以直接跳过。",
          estimatedMinutes: vocab.minutes,
          contentRef: { contentType: vocab.type, contentId: vocab.id },
        },
        4,
      );
    }
  }

  candidates.sort((a, b) => {
    const tierDiff = (tiers.get(a) ?? 3) - (tiers.get(b) ?? 3);
    if (tierDiff !== 0) return tierDiff;
    const byPriority = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (byPriority !== 0) return byPriority;
    return b.estimatedMinutes - a.estimatedMinutes;
  });

  // （裁剪会产生"任务说 10 分钟但内容要 25 分钟"的谎报）
  const kept: PlannedTask[] = [];
  let used = 0;

  for (const candidate of candidates) {
    if (used + candidate.estimatedMinutes <= available) {
      kept.push(candidate);
      used += candidate.estimatedMinutes;
    } else {
      deferred += candidate.estimatedMinutes;
    }
  }

  if (shortDay) {
    warnings.push(
      `今天有 ${available} 分钟，采用短日计划。下个学习日按当天时间重新安排。`,
    );
  } else if (deferred > 0) {
    warnings.push("有些补做今天未安排。下次会按当天时间选取能完成的内容。");
  }

  if (kept.length === 0) {
    warnings.push("今天没有可安排的内容。可以回来调整可用时间。");
  }

  return {
    tasks: kept,
    plannedMinutes: used,
    deferredMinutes: deferred,
    notes,
    warnings,
  };
}

function kindForSkill(skill: Skill): TaskKind {
  switch (skill) {
    case "listening":
      return "listening_comprehension";
    case "reading":
      return "reading_comprehension";
    case "writing":
      return "writing_drill";
    case "translation":
      return "translation_drill";
  }
}

/**
 * 题型由**素材类型**决定，而不是由所属模块决定。
 * 原因：词汇组也服务阅读能力，但它是词汇训练 ——
 * 若按模块命名，用户会看到"阅读训练"点进去却是单词填空。
 */
function kindForContent(type: TaskContentType, skill: Skill): TaskKind {
  switch (type) {
    case "vocabulary_set":
      return "vocabulary_recall";
    case "listening_pending":
      return "listening_comprehension";
    // 真实真题阅读大题与内容库的阅读篇章都归为阅读训练任务
    case "reading_target":
      return "reading_comprehension";
    default:
      return kindForSkill(skill);
  }
}

/** 任务标题同样按素材类型命名，保证标题与点进去的内容一致。 */
function titleForContent(option: ContentOption, skill: Skill, index: number): string {
  const suffix = index > 0 ? "（第二项）" : "";
  switch (option.type) {
    case "vocabulary_set":
      return `词汇训练 ${option.minutes} 分钟${suffix}`;
    case "reading_passage":
      return `阅读训练 ${option.minutes} 分钟${suffix}`;
    case "reading_target":
      return `真实真题阅读训练 · ${option.label ?? "阅读大题"}${suffix}`;
    case "writing_prompt":
      return `写作训练 ${option.minutes} 分钟${suffix}`;
    case "translation_prompt":
      return `翻译训练 ${option.minutes} 分钟${suffix}`;
    case "listening_pending":
      return `听力训练 ${option.minutes} 分钟${suffix}`;
    default:
      return titleForSkill(skill, option.minutes, index);
  }
}

function titleForSkill(skill: Skill, minutes: number, index: number): string {
  const suffix = index > 0 ? "（第二篇）" : "";
  switch (skill) {
    case "listening":
      return `听力训练 ${minutes} 分钟${suffix}`;
    case "reading":
      return `阅读训练 ${minutes} 分钟${suffix}`;
    case "writing":
      return `写作训练 ${minutes} 分钟${suffix}`;
    case "translation":
      return `翻译训练 ${minutes} 分钟${suffix}`;
  }
}

export function summarizeBudget(tasks: StudyTask[] | PlannedTask[]): string {
  const bySkill = new Map<Skill, number>();
  for (const task of tasks) {
    bySkill.set(task.skill, (bySkill.get(task.skill) ?? 0) + task.estimatedMinutes);
  }
  return [...bySkill.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([skill, minutes]) => `${SKILL_LABELS[skill]} ${minutes}min`)
    .join(" · ");
}
