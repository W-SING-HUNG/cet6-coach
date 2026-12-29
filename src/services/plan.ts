import { studyMinutes } from "@/domain/study-clock";
import { contentRepository } from "@/content";
import { planDay, daysUntil, type ContentCatalog, type ContentOption, type PlannerInput, type PlannedTask } from "@/domain/planner";
import { readingRetestIdsOf } from "@/domain/reading-retest";
import { WRITTEN_EXAM_DURATION_MINUTES } from "@/domain/paper";
import { isReviewDeckTask } from "@/domain/review-deck";
import { studyAvailability, type StudyRestReason } from "@/domain/study-availability";
import type { DailyPlan, StudyPreferences, StudyTask, TaskContentRef } from "@/domain/models";
import type { ContentItem } from "@/content/types";
import { SKILL_LABELS, type Skill } from "@/domain/types";
import type { Repositories } from "@/repositories/ports";
import { addDays, isISODate, nowISO, todayISO } from "@/lib/date";
import { availableMinutesSchema } from "@/lib/validation";
import { isReadingTargetRef, listReadingTargetCandidates, readingContentOptions, projectReadingTask, canonicalTargetKey, type ReadingTargetCandidate } from "./reading-plan";
import { plannedReadingHref, taskHrefOf } from "@/domain/reading-target";
import { submitReadingRun, type SubmitReadingRunInput, type SubmitReadingRunResult } from "./expert-training";
import { listReadingRetests, type ReadingRetestSummary } from "./reading-retest";
import { getTaskReviewItems } from "./review-deck";
import { baselinePracticeFocus, cycleCalendar, cycleContext, cycleReadingSelection } from "./cycle-training";
import { cycleAvailability } from "@/domain/study-cycle";
import { intensiveTasks, mockSchedule } from "@/domain/intensive-plan";
import { drillContext } from "@/domain/drill-work";
import { drillReminders } from "./drill-reminders";
import type { StudyCycle } from "@/domain/models";

/**
 * Today 计划服务。
 *
 * 设计要点：计划只生成一次，之后由用户行为驱动重排（而不是每次渲染都重算）。
 * 这样"我今天做了什么"与"我今天的计划"是两个独立但一致的事实。
 */

export interface TodayTaskView {
  /** 仅同一科目当前仍有效的暂存位置。 */
  waitingToResume?: boolean;
  task: StudyTask;
  content: ContentItem | null;
  /** 内容素材是否就绪。false 时 UI 必须显示 pending 状态而不是假按钮。 */
  contentReady: boolean;
  contentPendingReason: string | null;
  minutesLabel: string;
  /**
   * 这条任务点下去会去哪。
   *
   * 阅读任务指向真实真题的 Expert Training 工作面；其余任务仍走旧执行器。
   * 规则由 `domain/reading-target` 的 `taskHrefOf` 唯一决定 —— 界面不得自己拼。
   */
  href: string;
  /** 该任务是否为真实真题阅读训练（界面据此措辞，不再靠 kind 猜）。 */
  isRealPaperReading: boolean;
  displayTitle: string;
  /**
   * **面向学习者的时长**（分钟）。
   *
   * 阅读任务用它**真实目标**的排练预算，而不是历史合成素材的时长。
   * 没有可用的真实目标时为 `null` —— **不编造**一个数字。
   */
  displayMinutes: number | null;
  /**
   * canonical 目标身份（`paperId::sectionId`），仅阅读任务有值。
   *
   * 用途是判断两个入口是否指向**同一个地方**（Today 的重复 CTA 检测）。
   * 它是领域标识，不是 URL 字符串 —— 与 URL 怎么写无关。
   */
  canonicalKey: string | null;
  /**
   * 这个 canonical 目标在今天的计划里**已经被更优先的另一条任务占用**。
   *
   * 例：一条「补做」的历史阅读任务与今天新排的阅读任务恰好解析到**同一个**
   * 真实大题。它们是同一件事，不该同时给出两个按钮 ——
   * 界面对这类任务不提供独立 CTA，而是说明它与哪一条是同一部分。
   */
  canonicalDuplicate: boolean;
  /**
   * **这条阅读任务是一件历史事实**：它在旧合成体系下已经完成。
   *
   * 它不收敛、不重包装、没有 canonical 目标。界面对它必须保持历史原样：
   * 沿用历史标题与时长，**不得**显示真实真题来源徽标，
   * **不得**提供任何"去练真题"的动作。见 `projectReadingTask` 的注释。
   */
  isHistoricalCompleted: boolean;
  /**
   * **面向学习者的有效分钟数**（F8）。
   *
   * 当前计划里的一切聚合（配比、计划占用量、顺延量）都必须用它，
   * 而不是 `task.estimatedMinutes` —— 后者是**历史行里存的原始值**，
   * 对一条被投影过的阅读任务来说那个数字属于早已作废的合成素材。
   *
   * 规则（唯一实现，见 `effectiveMinutesOf`）：
   * - 投影成功的阅读任务 → 真实目标的排练预算（`displayMinutes`）
   * - 其他任务 → 现有任务时长
   * - **不可用的投影阅读任务 → `null`**：它今天不构成可执行工作量，
   *   不得把旧的合成时长当作当前工作量计进去。
   * - 历史已完成任务 → 它不构成今天的工作量，同样为 `null`。
   */
  effectiveMinutes: number | null;
  /**
   * 解析出的 canonical 真实真题目标（仅"已收敛"的阅读任务有值）。
   *
   * 服务层内部与测试用它核对"展示的卷次/时长/跳转"三者是否来自**同一个**
   * 目标 —— 它们必须同源，否则会出现"标题说是 A、点下去去了 B"。
   */
  candidate: ReadingTargetCandidate | null;
}

/**
 * 面向学习者的**有效分钟数**规则（F8）—— 唯一实现。
 *
 * ── 为什么必须收敛到一处 ──
 *
 * 同一个任务会出现在 CTA、任务清单、Practice 计划区，以及若干聚合
 * （今日配比、计划占用量、顺延量）。只要任何一处继续读
 * `task.estimatedMinutes`，页面上就会出现自相矛盾的数字：
 * CTA 说 7 分钟，配比说 12 分钟，而同一条任务只有一份。
 *
 * 因此聚合与展示都必须经过这一个函数，而不是各自 `?? task.estimatedMinutes`。
 *
 * ── 规则（都在"这条任务对今天的计划说了什么真话"这一个判据之下）──
 *
 * 1. **重复项 → `null`。** 两行指向同一个 canonical 目标时，用户只会做一次；
 *    界面也已经不给它独立 CTA（显示「与上一条同一部分」）。
 *    既然它不是**可单独执行的**工作量，就不该在那个目标之外再计一次时长 ——
 *    否则计划负载会虚高到超过可用时间（实测：64 > 60），
 *    而用户看到的"计划占用"就成了一句办不到的话。
 * 2. **不可执行的投影阅读任务 → `null`。** 它今天不是可执行的工作量，
 *    因此不得把旧合成时长（12 分钟）当作当前工作量计进去。
 * 3. **投影成功的阅读任务 → 真实目标的排练预算。**
 * 4. **其余任务 → 任务自身的时长**（含已完成的历史合成任务：它**确实**占用过
 *    当天的时间，抹掉会让"计划占用"小于"已完成"，读起来是坏的）。
 */
export function effectiveMinutesOf(view: TodayTaskView): number | null {
  // 1) 重复项：同一目标只算一次
  if (view.canonicalDuplicate) return null;
  if (view.task.status === "completed") return view.displayMinutes;
  // 2) 不可执行的投影阅读任务：今天不可执行 → 不构成当前工作量
  if ((view.isRealPaperReading || view.task.kind === "review") && !view.contentReady) return null;
  // 3) 投影成功的阅读任务：用真实目标的排练预算
  if (view.isRealPaperReading) return view.displayMinutes;
  // 4) 其余任务：用任务自身的时长
  return view.task.estimatedMinutes;
}

export interface TodayView {
  date: string;
  cyclePause: "upcoming" | "ended" | "canceled" | null;
  examDate: string;
  daysRemaining: number;
  examCountdownActive: boolean;
  targetScore: number;
  examName: string;
  availableMinutes: number;
  plannedMinutes: number;
  completedMinutes: number;
  completedCount: number;
  parkedCount: number;
  totalCount: number;
  progress: number;
  tasks: TodayTaskView[];
  nextTask: TodayTaskView | null;
  warnings: string[];
  notes: string[];
  /** 今天是否为"短日"（可用时间明显低于常规），用于 UI 提示 */
  isShortDay: boolean;
  regularMinutes: number;
  restReason: StudyRestReason | "no-time" | null;
  /** 今天的复习队列 */
  dueReviewCount: number;
  hasDiagnostic: boolean;
  recentActivity: Array<{ date: string; minutes: number; tasksCompleted: number }>;
  /** 已顺延到明天的分钟数（因时间不足） */
  deferredMinutes: number;
  /**
   * 今天是否已经有一条**指向某个 canonical 真实真题目标**的阅读任务。
   *
   * ── 为什么这必须由服务层算，而不是让界面比字符串 ──
   *
   * Today 有两个可能指向同一份真实大题的入口：主导动作（"下一步"/"补做"）
   * 与次强调的「随时可做」行。Product UI V2 要求**一个主导动作** ——
   * 两个入口指向同一目的地却挂着不同文案，会让学习者先做一次无意义的取舍。
   *
   * 界面若自己比较 href 字符串，就会把"同一个目标"绑在 URL 的书写形式上
   * （编码、尾斜杠、大小写任一变化都会让重复入口悄悄回来）。
   * 这里用领域标识（`canonicalKey`）判断，因此比较的是**目标身份**。
   */
  hasPrimaryReadingTarget: boolean;
}

function resolveContent(ref: TaskContentRef | null): ContentItem | null {
  if (!ref || !ref.contentId) return null;
  // 复习任务引用的是队列而不是内容文件，内容库里没有对应条目
  if (ref.contentType === "review_deck" || ref.contentType === "reading_retest" || ref.contentType === "guided_drill") return null;
  /**
   * 真实真题阅读大题**刻意不在内容库里**。
   *
   * 它的正文来自私有规范包，由 `content/paper` 的 catalog 按内容版本读取
 * 这里返回 null 是正确的：它的可用性由
   * `resolveReadingTask` 判定，而不是由内容库判定。
   */
  if (isReadingTargetRef(ref.contentType)) return null;
  return contentRepository.getItem(ref.contentType, ref.contentId);
}

/**
 * ── canonical 目标的认领：同一个目标只被认领一次（F2）──
 *
 * 这段逻辑有**两个**消费方，而它们必须用同一套判据：
 *
 * 1. `getTodayView` 用它决定谁是重复项 —— 重复项不计入计划负载；
 * 2. `ensurePlan` 用它决定逾期补做任务要预留多少分钟 ——
 *    同一份材料只可能被做一次，它的投影差额也只能预留一次。
 *
 * ── 为什么必须抽出来共用 ──
 *
 * 两个消费方各自算过一遍时，**两个方向相反的漂移都实测出现过**：
 *
 * - 预留**不足** ⇒ 计划占用虚高到超过可用时间（实测超出可用预算）；
 * - 预留**过度** ⇒ 明明有可用时间与可执行内容，却排不出计划
 *   （实测 6 条同一目标的逾期别名把 60 分钟日压到只剩 13 分钟，
 *   10 条时只剩 7 分钟，30 分钟日直接归零）。
 *
 * 后者的根因正是"每个别名各预留一次"：同一份材料被当成了 N 份独立工作量。
 * 把认领逻辑收敛到一处，这两种漂移就不再可能各自发生。
 *
 * 已完成的同目标任务先认领，其余按进行中、待完成、跳过排序。
 * 完成交卷后，同一大题的待做别名因此不会重新成为主动作。
 *
 * 判据是领域标识（`canonicalKey`），不是 href / 标题 / 任务 id：
 * 编码、尾斜杠、大小写任何变化都不会让同一个目标被当成两个，
 * 而两条时长或标题偶然相同的**不同**任务也不会被错误合并。
 */
function claimCanonicalTargets(views: TodayTaskView[]): {
  /** 被判为重复（同一目标已被更优先的一条认领）的任务 id。 */
  duplicateIds: Set<string>;
  /**
   * 按 canonical 目标分组，组内**全部**别名（含被认领的那一条）。
   *
   * 只有带 canonical 身份的任务才会进组 —— 身份未知 / 不可执行的任务
   * **不参与分组**，因此不会互相抵消成"已去重"。
   */
  byCanonicalKey: Map<string, TodayTaskView[]>;
} {
  const claimed = new Set<string>();
  const claimOrder = [
    ...views.filter((view) => view.task.status === "completed"),
    ...views.filter((view) => view.task.status === "in_progress"),
    ...views.filter((view) => view.task.status === "pending"),
    ...views.filter((view) => view.task.status === "skipped"),
  ];
  const duplicateIds = new Set<string>();
  const byCanonicalKey = new Map<string, TodayTaskView[]>();

  for (const view of claimOrder) {
    // 没有 canonical 身份：既不认领，也不判重（不得猜测它是哪一份材料）
    if (!view.canonicalKey) continue;
    const group = byCanonicalKey.get(view.canonicalKey);
    if (group) group.push(view);
    else byCanonicalKey.set(view.canonicalKey, [view]);
    if (claimed.has(view.canonicalKey)) duplicateIds.add(view.task.id);
    else claimed.add(view.canonicalKey);
  }

  return { duplicateIds, byCanonicalKey };
}

/** 投影后的真实用时参与装箱，历史任务行留在原计划里。 */
function partitionOutstandingForPlanning(
  repos: Repositories,
  profileId: string,
  outstanding: StudyTask[],
): {
  representatives: PlannerInput["outstandingTasks"];
  duplicateAliases: Array<{ task: StudyTask; canonicalKey: string }>;
} {
  const views = outstanding.map((task) => toTaskView(repos, profileId, task));
  const { byCanonicalKey } = claimCanonicalTargets(views);
  const representatives: PlannerInput["outstandingTasks"] = [];
  const duplicateAliases: Array<{ task: StudyTask; canonicalKey: string }> = [];
  for (const view of views) {
    const key = view.canonicalKey;
    if (key && byCanonicalKey.get(key)?.[0].task.id !== view.task.id) {
      duplicateAliases.push({ task: view.task, canonicalKey: key });
    } else {
      representatives.push({
        ...view.task,
        estimatedMinutes: effectiveMinutesOf(view) ?? 0,
        projectedContentId: key ?? undefined,
      });
    }
  }
  return { representatives, duplicateAliases };
}

function toTaskView(
  repos: Repositories, profileId: string, task: StudyTask,
  reviewContext?: { date: string; pendingRetestIds: ReadonlySet<string> },
): TodayTaskView {
  /*
   * 阅读类任务（含**历史合成行**）统一走投影。
   *
   * 判据是任务的 kind，不是它的引用类型 —— 因为需要被收敛的正是那些
   * 引用 `practice-library.ts` 的旧行。投影会给出当前 canonical 真实目标
   * 及其真实卷次/大题名/排练预算；历史 DB 行本身一个字节都不改。
   */
  const projection = projectReadingTask(repos, profileId, task);
  const completedReading = task.status === "completed" && isReadingTargetRef(task.contentRef?.contentType);
  const measured = completedReading ? task.contentRef?.readingMinutes : undefined;

  if (projection.kind === "converged") {
    const { candidate, href } = projection;
    const duration = measured ?? candidate.minutes;
    return {
      task,
      content: null,
      contentReady: true,
      contentPendingReason: null,
      minutesLabel: `${duration} 分钟`,
      href,
      isRealPaperReading: true,
      // 用真实目标的卷次与大题名，而不是历史行里那句合成素材标题
      displayTitle: `真实真题阅读训练 · ${candidate.label}`,
      displayMinutes: duration,
      canonicalKey: canonicalTargetKey(candidate),
      // 由 getTodayView 统一裁决（同一目标只认领一次）
      canonicalDuplicate: false,
      isHistoricalCompleted: false,
      /*
       * 初值由 `toTaskView` 给出；`getTodayView` 在裁决完重复标记后会**重算**
       * （见那里的注释）—— 因为重复项不该计入计划负载，
       * 而"谁是重复"要到那时才知道。
       */
      effectiveMinutes: duration,
      candidate,
    };
  }

  if (projection.kind === "unavailable") {
    return {
      task,
      content: null,
      contentReady: false,
      contentPendingReason: projection.reason,
      // 已交卷任务保留当时的预算。待做任务缺少有效目标时没有可信时长。
      minutesLabel: completedReading ? `${measured ?? task.estimatedMinutes} 分钟` : "",
      href: taskHrefOf(task.id, task.contentRef),
      isRealPaperReading: true,
      /*
       * 标题也不能沿用历史行（F1 的同一条理由）。
       *
       * 历史行写的是「阅读训练 12 分钟」—— 那是合成素材的语义，
       * 而"12 分钟"这个数字属于一份早已不再被使用的材料。
       * 把它摆在"不可用"的任务上，会让学习者以为产品里有一份
       * 12 分钟的合成阅读训练（它其实已经不存在了）。
       *
       * 这里用中性的领域措辞：说明它是阅读训练、且尚未解析到目标。
       * 具体**为什么**不可用由 `contentPendingReason` 给出（模考保留 /
       * 库为空 / 内容包不可用），那是三件不同的事。
       */
      displayTitle: completedReading ? task.title : "阅读训练 · 待重新安排",
      displayMinutes: completedReading ? measured ?? task.estimatedMinutes : null,
      canonicalKey: null,
      canonicalDuplicate: false,
      isHistoricalCompleted: false,
      effectiveMinutes: completedReading ? measured ?? task.estimatedMinutes : null,
      candidate: null,
    };
  }

  /*
   * **历史事实**：旧合成体系下**已完成**的阅读任务。
   *
   * 它不收敛、不重包装 —— 当时用户做的是一份合成阅读题，不是任何真题。
   * 因此这里原样沿用它的历史语义，并且：
   * - 让 F7/F8 依赖的字段保持历史值（标题与时长都是当年的）；
   * - `isRealPaperReading` 由**调用方**在 typed 收口处置为 false
   *   （见下方 `materialize`：只有 `converged` 才算真实真题）。
   */
  if (projection.kind === "historical_completed") {
    return {
      task,
      content: resolveContent(task.contentRef),
      contentReady: false,
      contentPendingReason: null,
      minutesLabel: `${task.estimatedMinutes} 分钟`,
      href: taskHrefOf(task.id, task.contentRef),
      isRealPaperReading: false,
      displayTitle: task.title,
      displayMinutes: task.estimatedMinutes,
      canonicalKey: null,
      canonicalDuplicate: false,
      isHistoricalCompleted: true,
      /*
       * 它的分钟数**照常计入**今天的聚合 —— 它当时确实占用了那段时间。
       * F9 约束的是语义（不得被重新标记为真题），不是抹掉它的时长。
       */
      effectiveMinutes: task.estimatedMinutes,
      candidate: null,
    };
  }

  // 已提交的任务使用练习记录里的用时。没有关联记录的旧任务保留预算。
  const minutes = task.status === "completed"
    ? repos.records.getSessionForTask(profileId, task.id)?.durationMinutes ?? task.estimatedMinutes
    : task.estimatedMinutes;
  const content = resolveContent(task.contentRef);
  const isReview = task.kind === "review" || task.contentRef?.contentType === "review_deck";
  const missing = task.contentRef !== null && content === null && !isReview && task.contentRef.contentType !== "guided_drill";
  let pending = content?.type === "listening_pending" ? content.reason : null;
  if (missing) pending = "该任务引用的内容不存在，可能是内容库更新导致的引用失效。";
  if (reviewContext && task.status !== "completed") {
    if (task.contentRef?.contentType === "reading_retest" && !readingRetestIdsOf(task.contentRef)
      .some((id) => reviewContext.pendingRetestIds.has(id))) {
      pending = "这组错题当前不可继续。可以开始今天的其他练习。";
    } else if (isReviewDeckTask(task) && getTaskReviewItems(repos, profileId, task, reviewContext.date).length === 0) {
      pending = "这组复习目前没有待做的项目。";
    }
  }

  return {
    task,
    content,
    contentReady: pending === null,
    contentPendingReason: pending,
    minutesLabel: `${minutes} 分钟`,
    href: taskHrefOf(task.id, task.contentRef),
    isRealPaperReading: false,
    displayTitle: task.title,
    displayMinutes: minutes,
    canonicalKey: null,
    canonicalDuplicate: false,
    isHistoricalCompleted: false,
    effectiveMinutes: minutes,
    candidate: null,
  };
}

export function plannedTaskHref(view: TodayTaskView): string {
  return view.isRealPaperReading && view.contentReady &&
    (view.task.status === "pending" || view.task.status === "in_progress")
    ? plannedReadingHref(view.href, view.task.id)
    : view.href;
}

export function getPlannedReadingReview(
  repos: Repositories, profileId: string, taskId: string, today: string,
): { task: StudyTask; pending: ReadingRetestSummary[]; total: number; answered: number } | null {
  const plan = repos.plan.getPlan(profileId, today);
  const task = plan?.tasks.find((item) => item.id === taskId && item.status !== "skipped");
  if (!task) return null;
  const ids = readingRetestIdsOf(task.contentRef);
  if (ids.length === 0) return null;
  const due = new Map(listReadingRetests(repos, profileId, today).due.map((item) => [item.id, item]));
  const pending = task.status === "completed" ? [] : ids.flatMap((id) => {
    const item = due.get(id);
    return item ? [item] : [];
  });
  const answered = ids.filter((id) => repos.readingRetests.get(profileId, id)?.lastReviewedOn === today).length;
  return { task, pending, total: ids.length, answered };
}

/** 链接上的任务 ID 只表达来处，归属与试卷目标以当前数据库为准。 */
export function getPlannedReadingTask(
  repos: Repositories,
  profileId: string,
  taskId: unknown,
  paperId: string,
  sectionId: string,
): { task: StudyTask; candidate: ReadingTargetCandidate } | null {
  if (typeof taskId !== "string" || !taskId) return null;
  const task = repos.plan.getTask(taskId);
  if (!task || (task.status !== "pending" && task.status !== "in_progress")) return null;
  const plan = repos.plan.getPlanById(task.planId);
  if (plan?.profileId !== profileId) return null;

  const projection = projectReadingTask(repos, profileId, task);
  if (projection.kind !== "converged") return null;
  const { candidate } = projection;
  if (candidate.paperId !== paperId || candidate.sectionId !== sectionId) return null;
  if (plan.tasks.some((other) =>
    other.status === "completed" && other.contentRef?.contentType === "reading_target" &&
    other.contentRef.contentId === canonicalTargetKey(candidate),
  )) return null;
  return { task, candidate };
}

export function submitPlannedReadingRun(
  repos: Repositories,
  profileId: string,
  input: SubmitReadingRunInput,
  taskId?: string,
  confirmedMinutes?: number,
): SubmitReadingRunResult {
  if (!taskId) return submitReadingRun(repos, profileId, input);
  if (confirmedMinutes !== undefined &&
      (!Number.isSafeInteger(confirmedMinutes) || confirmedMinutes < 1 || confirmedMinutes > 600)) {
    return { ok: false, code: "invalid", error: "本次用时请填 1 到 600 的整数分钟。" };
  }

  return repos.transaction(() => {
    const run = repos.expert.getRun(input.runId);
    const planned = run?.profileId === profileId
      ? getPlannedReadingTask(repos, profileId, taskId, run.paperId, run.sectionId)
      : null;
    // 用户修正过的计时只用于活动量和排课，不让离开页面的时间进入答题速度证据。
    const adjusted = planned && confirmedMinutes && input.elapsedSeconds &&
      studyMinutes(input.elapsedSeconds) !== confirmedMinutes;
    const submitted = submitReadingRun(repos, profileId, adjusted ? { ...input, elapsedSeconds: null } : input);
    if (submitted.ok && planned && submitted.result.summary.skipped < submitted.result.summary.total) {
      const { task, candidate } = planned;
      const seconds = submitted.result.durationSeconds;
      const readingMinutes = confirmedMinutes ?? (seconds === null ? undefined : studyMinutes(seconds));
      const completed = repos.plan.completeTask(task.id, submitted.result.submittedAt, {
        title: `真实真题阅读训练 · ${candidate.label}`,
        estimatedMinutes: candidate.minutes,
        contentRef: { contentType: "reading_target", contentId: canonicalTargetKey(candidate),
          ...(readingMinutes && { readingMinutes, readingRunId: submitted.result.runId }) },
      });
      if (!completed) throw new Error("今日任务状态已变化，交卷未保存。");
      if (readingMinutes && readingMinutes > candidate.minutes) {
        fitAfterOverrun(repos, profileId, task.planId);
      }
    }
    return submitted;
  });
}

/**
 * 把内容库映射成 planner 需要的目录。
 *
 * planner 不接受内容对象，只接受 `{id, type, minutes}` 加少量可选排序/文案位：
 * 它对内容的内容一无所知，只负责排时间。这样内容库变化不会影响 planner 的测试。
 *
 * ── 阅读这一格来自哪里（本次收敛的核心）──
 *
 * 它来自**已导入的真实真题**里可训练的阅读大题，而不是
 * `practice-library.ts` 的合成篇章。`candidates` 可以由调用方预先算好传入 ——
 * 发现候选需要解析试卷包，同一次渲染里算两遍是浪费。
 */
export function getContentCatalog(
  repos: Repositories,
  profileId: string,
  candidates?: ReadingTargetCandidate[],
): ContentCatalog {
  const toOption = (item: ContentItem): ContentOption => ({
    id: item.id,
    type: item.type,
    minutes: item.estimatedMinutes,
  });

  const reading = readingContentOptions(
    candidates ?? listReadingTargetCandidates(repos, profileId),
  );

  return {
    // 词汇组仍然服务阅读能力，但它是**加分项**：planner 只把 PRIMARY_CONTENT_TYPE
    // 当作主题材，因此词汇不会被这条目录挤掉（见 planner 的注释）。
    reading: [...reading, ...contentRepository.listVocabularySets().map(toOption)],
    writing: contentRepository.listWritingPrompts().map(toOption),
    translation: contentRepository.listTranslationPrompts().map(toOption),
    // 听力：只把真正可播放的素材计入。Phase 1 的 listening_pending 是"缺素材声明"，
    // 不是内容，因此刻意不放入目录 —— 否则 planner 会排出一个点不开的听力任务。
    listening: [],
  };
}

/**
 * 当前真正有可执行素材的模块。
 * 由内容库推导，内容补齐后听力会自动回到计划里，不需要改代码。
 *
 * 阅读的"可执行"如今等价于"库里至少有一个训练池中的真实真题阅读大题" ——
 * 空库时它会自然消失，于是 planner 不会排出一条点进去没有内容的阅读任务。
 */
export function getExecutableSkills(
  repos: Repositories,
  profileId: string,
  catalog?: ContentCatalog,
): Skill[] {
  const resolved = catalog ?? getContentCatalog(repos, profileId);
  return (Object.keys(resolved) as Skill[]).filter((skill) => (resolved[skill] ?? []).length > 0);
}

function studyPreferencesFor(repos: Repositories, profileId: string): StudyPreferences {
  const profile = repos.learner.getProfile();
  return profile?.id === profileId ? profile.preferences : { weekdayMinutes: 60, weekendMinutes: 120 };
}

export function regularMinutesFor(repos: Repositories, profileId: string, date: string): number {
  return cycleAvailability(date, studyPreferencesFor(repos, profileId), intensiveOn(repos, profileId, date)?.intensiveMinutes).minutes;
}

function intensiveOn(repos: Repositories, profileId: string, date: string) {
  const cycle = repos.studyCycles.getLatest(profileId);
  return cycle?.intensiveMinutes && cycle.startOn <= date && date <= cycle.endOn ? cycle : null;
}

function intensiveDay(
  repos: Repositories, cycle: StudyCycle, preferences: StudyPreferences, today: string,
  minutes: number, used: number, done: StudyTask[], started: StudyTask[], reviews: PlannedTask[], targetScore?: number,
) {
  const calendar = cycleCalendar(repos, cycle, today, preferences, minutes);
  const results = repos.studyCycles.listMocks(cycle.profileId).filter((mock) =>
    mock.cycleId === cycle.id && mock.date <= today && mock.date <= cycle.endOn);
  const mock = mockSchedule(calendar, today, results, used + reservedMinutes(started, true), targetScore).find((slot) => slot.date === today && !slot.recorded);
  const budget = minutes - used - reservedMinutes(started);
  // 导入过的可训练阅读题仍走原有计时、逐题批改和错题队列。所有保留卷继续隔离。
  const candidate = !mock && budget > 0 && !results.some((row) => row.date === today)
    ? listReadingTargetCandidates(repos, cycle.profileId).find((item) =>
        item.questionCount > 0 && (item.lastRunStatus === null || item.lastRunStatus === "in_progress"))
    : null;
  const readingTask: PlannedTask | null = candidate ? {
    kind: "reading_comprehension", skill: "reading", priority: "core",
    title: candidate.label, estimatedMinutes: candidate.minutes,
    contentRef: { contentType: "reading_target", contentId: candidate.refId },
    rationale: "用训练卷独立完成一组题，核对每道错题的原文依据。留作整卷模考的题请勿提前练习。",
  } : null;
  const recallCount = budget >= 5 ? drillReminders(repos, cycle.profileId, today, cycle).length : 0;
  return intensiveTasks({ calendar, today, results, targetScore, budget, done: [...done, ...started], mock, reviews, readingTask,
    context: drillContext(repos.records.listGuidedNotes(cycle.profileId, cycle.startOn, today)),
    recallDue: recallCount > 0, recallCount });
}

function cyclePauseOn(repos: Repositories, profileId: string, date: string): TodayView["cyclePause"] {
  const cycle = repos.studyCycles.getLatest(profileId);
  if (!cycle) return null;
  if (cycle.endOn < cycle.startOn) return "canceled";
  if (date < cycle.startOn) return "upcoming";
  return date > cycle.endOn ? "ended" : null;
}

/** 阶段检查先占一个完整大题的预算，其他任务仍使用日计划的时间分配规则。 */
function dailyTraining(
  repos: Repositories, profileId: string, date: string, preferences: StudyPreferences, budget: number,
  started: StudyTask[],
) {
  const cycle = repos.studyCycles.getLatest(profileId);
  const candidates = budget > 0 ? listReadingTargetCandidates(repos, profileId) : [];
  let focus: PlannedTask | null = null;
  let since = addDays(date, -14);
  let reading = candidates;
  if (budget > 0 && cycle && cycle.startOn <= date && cycle.endOn >= date) {
    const { calendar, evidence } = cycleContext(repos, cycle, date, preferences);
    const phase = calendar.currentPhase!;
    since = phase.startOn;
    const selection = cycleReadingSelection(repos, profileId, calendar, evidence, candidates, budget);
    const target = selection.focus;
    if (target && target.minutes <= budget) {
      focus = {
        kind: "reading_comprehension",
        skill: "reading",
        priority: "core",
        title: target.label,
        rationale: `${phase.label}。请独立答完全部 ${target.questionCount} 题再交卷，保留本次正确率与用时。`,
        contentRef: { contentType: "reading_target", contentId: target.refId },
        estimatedMinutes: target.minutes,
      };
    }
    // 当前需要一份新题时，旧卷和不符合复测条件的题不能替代它。
    reading = selection.needsFresh ? [] : candidates.filter((item) => !selection.reserved.has(item.refId));
    const practice = phase.kind === "targeted" && baselinePracticeFocus(evidence);
    if (practice) {
      // 进行中的练习仍优先。其余同进度的题，优先练这次摸底中错误比例较高的题型。
      reading = reading.map((item) => {
        const sameType = item.sectionType === practice.sectionType && item.sourceKind === practice.sourceKind;
        return {
          ...item,
          priorityRank: 2 * item.priorityRank + (sameType ? 0 : 1),
          rationaleNote: sameType ? `摸底时这类题有失分。先独立作答，再核对错因。${item.rationaleNote}` : item.rationaleNote,
        };
      });
    }
  }
  const remaining = budget - (focus?.estimatedMinutes ?? 0);
  const catalog: ContentCatalog = remaining > 0 ? getContentCatalog(repos, profileId, reading) : {};
  // Both the catalog and unfinished work can contain the same prompt as an active draft.
  const reserved = new Set(started.flatMap(task => task.contentRef && !isReviewDeckTask(task) && task.kind !== "guided_drill"
    ? [task.contentRef.contentId] : []));
  if (reserved.size) {
    for (const skill of Object.keys(catalog) as Skill[]) {
      catalog[skill] = catalog[skill]?.filter(option => !reserved.has(option.id));
    }
  }
  const outstanding = remaining > 0
    ? repos.plan.getOutstandingCoreTasks(profileId, date, since).filter(task =>
        task.kind !== "review" && (!task.contentRef || !reserved.has(task.contentRef.contentId)))
    : [];
  // 本阶段留给后续检查的题，也不能通过旧计划的补做路径被提前占用。
  const eligible = new Set(reading.map((item) => item.refId));
  const filtered = reading === candidates ? outstanding : outstanding.filter((task) =>
    task.kind !== "reading_comprehension" ||
    (task.contentRef?.contentType === "reading_target" && eligible.has(task.contentRef.contentId))
  );
  return { focus, remaining, catalog, ...partitionOutstandingForPlanning(repos, profileId, filtered) };
}

/** 当天已占用的计划时间。阶段余量提示与实际排课使用同一算法。 */
export function completedPlanMinutes(repos: Repositories, profileId: string, plan: DailyPlan | null) {
  return (plan?.tasks ?? []).reduce((sum, task) =>
    task.status === "completed" ? sum + (effectiveMinutesOf(toTaskView(repos, profileId, task)) ?? 0) : sum, 0);
}

function hasDraftContent(task: StudyTask) {
  const type = task.contentRef?.contentType;
  return isReviewDeckTask(task) || type === "vocabulary_set" || type === "translation_prompt" || type === "writing_prompt";
}

/** Reserve the existing assignment. The answer itself stays in the learner's tab. */
export function startExercise(repos: Repositories, profileId: string, taskId: string) {
  return repos.transaction(() => {
    const date = todayISO();
    const plan = repos.plan.getPlan(profileId, date);
    if (!plan?.availableMinutes || cyclePauseOn(repos, profileId, date)) return false;
    const task = plan.tasks.find(item => item.id === taskId);
    if (!task || !hasDraftContent(task) || (task.status !== "pending" && task.status !== "in_progress")) return false;
    if (isReviewDeckTask(task) ? !getTaskReviewItems(repos, profileId, task, date).length : !resolveContent(task.contentRef)) {
      return false;
    }
    return task.status === "in_progress" || repos.plan.updateTaskStatus(taskId, "in_progress", null)?.status === "in_progress";
  });
}

function startedAssignments(plan: DailyPlan | null, includeGuided = true) {
  return plan?.tasks.filter(task => task.status === "in_progress" && (hasDraftContent(task) ||
    (includeGuided && task.kind === "guided_drill" && task.contentRef?.contentType === "guided_drill"))) ?? [];
}

function reservedMinutes(tasks: StudyTask[], excludeMock = false) {
  return tasks.reduce((sum, task) =>
    excludeMock && task.contentRef?.contentId === "mock" ? sum : sum + task.estimatedMinutes, 0);
}

/** 已开始的分项也占用整卷所需的连续时间。正在计时的整卷本身不重复占位。 */
export function minutesBeforeMock(repos: Repositories, profileId: string, plan: DailyPlan | null) {
  return completedPlanMinutes(repos, profileId, plan) + reservedMinutes(startedAssignments(plan), true);
}

/** 超时只压缩原清单，绝不把提前完成、刚做过的题或新的学科再塞进来。 */
export function fitAfterOverrun(repos: Repositories, profileId: string, planId: string) {
  const plan = repos.plan.getPlanById(planId);
  if (!plan || plan.profileId !== profileId) return;
  const used = completedPlanMinutes(repos, profileId, plan);
  let left = Math.max(0, plan.availableMinutes - used);
  const views = plan.tasks.map(task => toTaskView(repos, profileId, task));
  const { duplicateIds } = claimCanonicalTargets(views);
  const open = views.filter(({ task }) => !duplicateIds.has(task.id) &&
    (task.status === "pending" || task.status === "in_progress"));
  if (open.reduce((sum, item) => sum + (item.effectiveMinutes ?? 0), 0) <= left) return;
  // 另一页可能已经开始计时或作答。保留原任务和编号，只给尚未开始的任务重新分配时间。
  const active = open.filter(v => v.task.status === "in_progress");
  const pending = open.filter(v => v.task.status === "pending");
  const reserved = active.reduce((sum, view) => sum + (view.effectiveMinutes ?? 0), 0);
  left = Math.max(0, left - reserved);
  const tasks: Array<Omit<StudyTask, "id"> & { id?: string }> = [
    ...plan.tasks.filter(t => t.status === "completed" || t.status === "skipped"),
    ...active.map(v => v.task),
  ];
  // 短时优先收尾。整卷、线上题组和到期复习的题量固定，不压成几分钟。
  const correction = pending.find(v => v.task.contentRef?.contentId === "correction");
  let reserve = correction && left >= 5 ? Math.min(left < 15 ? left : 5, correction.task.estimatedMinutes) : 0;
  for (const view of pending) {
    const { task, effectiveMinutes } = view;
    if (view === correction) reserve = 0;
    const room = left - reserve;
    if (effectiveMinutes === null || room <= 0) continue;
    if (effectiveMinutes <= room) {
      tasks.push(task);
      left -= effectiveMinutes;
    } else if (task.kind === "guided_drill" && task.contentRef?.contentId !== "mock" && room >= 5) {
      const rationale = task.contentRef?.continuation ? task.rationale
        : view === correction || task.contentRef?.contentId === "recall"
          ? "时间有限，选一处最重要的错题，先回忆，再核对。"
          : "只选一小段或一道题，独立做完再核对。来不及可以保存进度。";
      tasks.push({ ...task, id: undefined, rationale, estimatedMinutes: room });
      left -= room;
    }
  }
  repos.plan.savePlan(profileId, {
    ...plan, plannedForMinutes: Math.max(used + reserved, plan.availableMinutes - left),
    tasks: tasks.map((task, order) => ({ ...task, order })),
  });
}

/** 当天从阶段页主动登记整卷也要有对应任务。调用方在登记成绩的同一事务内完成它。 */
export function ensureTodayMockTask(repos: Repositories, profileId: string, today: string): StudyTask {
  const plan = ensurePlan(repos, profileId, today);
  const existing = plan.tasks.find((task) => task.kind === "guided_drill" &&
    task.contentRef?.contentId === "mock" && task.status !== "skipped");
  if (existing) return existing;
  const updated = repos.plan.savePlan(profileId, {
    ...plan,
    tasks: [...plan.tasks, {
      kind: "guided_drill", skill: "reading", priority: "core", title: "自主整卷模考",
      rationale: "从阶段计划登记的整卷训练。", estimatedMinutes: WRITTEN_EXAM_DURATION_MINUTES,
      contentRef: { contentType: "guided_drill", contentId: "mock" }, status: "pending", order: plan.tasks.length,
    }],
  });
  return updated.tasks[updated.tasks.length - 1];
}

/** 计时与作答绑定任务 ID。重排时只复用同一天、同一内容、要求和时长完全未变的任务。 */
function matchOpenTask(open: StudyTask[], task: PlannedTask) {
  const index = open.findIndex((item) =>
    item.kind === task.kind && item.skill === task.skill && item.estimatedMinutes === task.estimatedMinutes &&
    item.title === task.title && item.rationale === task.rationale &&
    item.contentRef?.contentType === task.contentRef?.contentType &&
    item.contentRef?.contentId === task.contentRef?.contentId);
  if (index >= 0) return open.splice(index, 1)[0].id;
}

/** 按日保存计划，设置变化或用户调整分钟数时重排未完成的部分。 */
export function ensurePlan(
  repos: Repositories,
  profileId: string,
  date: string,
  options?: { availableMinutes?: number | null; force?: boolean; generatedBy?: DailyPlan["generatedBy"] },
): DailyPlan {
  const existing = repos.plan.getPlan(profileId, date);
  const preferences = studyPreferencesFor(repos, profileId);
  const intensive = intensiveOn(repos, profileId, date);
  const availability = cycleAvailability(date, preferences, intensive?.intensiveMinutes);
  const protectedRest = availability.restReason === "lunar-new-year";
  // 首次打开这一天时才把单日预设带入任务。之后以「今日」里的调整或恢复常规为准。
  const preset = !existing && intensive
    ? repos.studyCycles.listDayOverrides(profileId, intensive.id).find((day) => day.date === date)?.minutes
    : undefined;
  const override = options?.availableMinutes !== undefined
    ? options.availableMinutes
    : existing?.todayMinutesOverride ?? preset ?? null;
  const availableMinutes = protectedRest ? 0 : override ?? availability.minutes;
  const paused = cyclePauseOn(repos, profileId, date);
  // 同一天保留答过的题组，强化练习还需处于有效阶段。临时休息时收起，恢复后沿用任务号。
  const started = !paused && !protectedRest ? startedAssignments(existing, !!intensive) : [];

  if (existing && existing.availableMinutes === availableMinutes && !options?.force && options?.availableMinutes === undefined &&
      ((!paused && availableMinutes > 0) || ((paused || existing.availableMinutes === 0) &&
        existing.tasks.every((task) => task.status === "completed" || task.status === "skipped" || started.includes(task))))) {
    return existing;
  }

  const profile = repos.skillProfile.get(profileId);
  const goal = repos.learner.getGoal(profileId);
  const examDate = goal && !preferences.examCountdownPaused && goal.examDate >= date ? goal.examDate : null;
  const done = (existing?.tasks ?? []).filter((task) => task.status === "completed");
  const doneMinutes = completedPlanMinutes(repos, profileId, existing);
  const occupied = doneMinutes + (availableMinutes > 0 ? reservedMinutes(started) : 0);
  const budgetForNewWork = paused ? 0 : Math.max(0, availableMinutes - occupied);
  const { focus, remaining, catalog, representatives, duplicateAliases } =
    dailyTraining(repos, profileId, date, preferences, intensive ? 0 : budgetForNewWork, started);
  const canPlan = remaining > 0;
  const output = planDay({
    today: date,
    examDate,
    targetScore: goal?.targetScore ?? 550,
    availableMinutes: intensive ? budgetForNewWork : remaining,
    totalDailyMinutes: availableMinutes,
    completedReviewMinutes: [...done, ...started].reduce((total, task) =>
      total + (task.kind === "review" ? task.estimatedMinutes : 0), 0),
    profile,
    dueReviewItems: budgetForNewWork && !started.some(isReviewDeckTask) ? repos.review.getDueItems(profileId, date) : [],
    readingRetestIds: budgetForNewWork ? listReadingRetests(repos, profileId, date).due.map((item) => item.id) : [],
    outstandingTasks: representatives,
    recentCompletedSkills: canPlan ? repos.records.getRecentlyPractisedSkills(profileId, addDays(date, -6)) : [],
    executableSkills: getExecutableSkills(repos, profileId, catalog),
    contentCatalog: catalog,
  });

  const tasks = intensive
    ? intensiveDay(repos, intensive, preferences, date, availableMinutes, doneMinutes, done, started,
      output.tasks.filter((task) => task.kind === "review"), goal?.targetScore)
    : focus ? [focus, ...output.tasks] : output.tasks;
  // 同目标的历史别名只在代表今天被排入时展示。
  const packedCanonicalKeys = new Set(
    tasks
      .map((task) => {
        // planner 排出的任务一定是 pending 的新任务
        const projection = projectReadingTask(repos, profileId, { ...task, status: "pending" });
        return projection.kind === "converged" ? canonicalTargetKey(projection.candidate) : null;
      })
      .filter((key): key is string => key !== null),
  );
  const persistedAliases = duplicateAliases.filter((alias) =>
    packedCanonicalKeys.has(alias.canonicalKey),
  );

  const kept = [...done, ...started];
  const open = (existing?.tasks ?? []).filter(item =>
    item.status === "pending" || (item.status === "in_progress" && !started.includes(item)));
  return repos.plan.savePlan(profileId, {
    date,
    availableMinutes,
    todayMinutesOverride: protectedRest ? null : override,
    plannedForMinutes: occupied + tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0),
    generatedBy: options?.generatedBy ?? (existing ? "deterministic_planner" : profile ? "diagnostic_initial" : "deterministic_planner"),
    notes: output.notes,
    // planner 的提示必须落库：它是用户理解"今天计划为何如此"的唯一来源
    warnings: intensive || paused || (!canPlan && availableMinutes > 0) || focus ? [] : output.warnings,
    tasks: [
      ...kept,
      ...tasks.map((task, index) => ({
        id: matchOpenTask(open, task),
        kind: task.kind,
        skill: task.skill,
        priority: task.priority,
        title: task.title,
        rationale: task.rationale,
        estimatedMinutes: task.estimatedMinutes,
        contentRef: task.contentRef,
        status: "pending" as const,
        order: kept.length + index,
      })),
      /*
       * 同一 canonical 目标的重复别名**仍然留在今天的计划里**（当且仅当该目标
       * 今天真的被排入，见上面 `persistedAliases`）。
       *
       * 它们不参与装箱（不占当天额度，见 `partitionOutstandingForPlanning`），
       * 但也不该从学习者眼前消失：界面会把它们显示为「与上一条同一部分」，
       * 让他知道自己还有这些历史条目，而不是以为它们被悄悄丢掉了。
       */
      ...persistedAliases.map(({ task }, index) => ({
        kind: task.kind,
        skill: task.skill,
        // 历史别名只用于展示。避免它们在下一天再次进入补做队列。
        priority: "optional" as const,
        title: task.title,
        rationale: task.rationale,
        estimatedMinutes: task.estimatedMinutes,
        contentRef: task.contentRef,
        status: "pending" as const,
        order: kept.length + tasks.length + index,
      })),
    ],
  });
}

export function getTodayView(repos: Repositories, profileId: string, date: string): TodayView {
  const plan = ensurePlan(repos, profileId, date);
  const goal = repos.learner.getGoal(profileId);
  const profile = repos.skillProfile.get(profileId);
  const examDate = goal?.examDate ?? addDays(date, 180);

  const preferences = studyPreferencesFor(repos, profileId);
  const availability = cycleAvailability(date, preferences, intensiveOn(repos, profileId, date)?.intensiveMinutes);
  const retests = plan.tasks.some((task) =>
    task.contentRef?.contentType === "reading_retest" && task.status !== "completed"
  ) ? listReadingRetests(repos, profileId, date).due : [];
  const reviewContext = { date, pendingRetestIds: new Set(retests.map((item) => item.id)) };
  // 临时休息时不展示未提交任务，也不把它计作完成或待办。
  const visible = plan.availableMinutes > 0 ? plan.tasks : plan.tasks.filter(task => task.status !== "in_progress");
  const built = visible.map((task) => {
    const view = toTaskView(repos, profileId, task, reviewContext);
    if (!task.contentRef?.resume) return view;
    const latest = visible.findLast(other => other.kind === "guided_drill" && other.status !== "skipped" &&
      other.contentRef?.contentId === task.contentRef?.contentId);
    if (latest?.id === task.id) return { ...view, waitingToResume: true };
    return { ...view, displayTitle: SKILL_LABELS[task.skill] + " · 已接续" };
  });

  /*
   * ── 同一 canonical 目标只能被"认领"一次（F2）──
   *
   * 认领规则由 `claimCanonicalTargets` 唯一实现 —— 它同时服务本函数
   * （决定谁是重复项）与 `ensurePlan`（决定逾期补做要预留多少分钟）。
   * 见那里的注释：两个消费方各自算一遍时，预留不足与过度预留**都**实测出现过。
   */
  const { duplicateIds } = claimCanonicalTargets(built);

  /*
   * ── 重复标记必须在 `effectiveMinutes` 之前落定 ──
   *
   * `effectiveMinutes` 依赖 `canonicalDuplicate`（重复项不计入计划负载），
   * 而重复是谁由下面的认领循环决定。因此认领必须先跑，
   * 再据此**重算**有效分钟数 —— 否则 `toTaskView` 里那个初值会留在原地，
   * 计划占用就会把同一份材料算两次（实测 64 > 60）。
   */
  const tasks = built
    .map((view) => (duplicateIds.has(view.task.id) ? { ...view, canonicalDuplicate: true } : view))
    .map((view) => ({ ...view, effectiveMinutes: effectiveMinutesOf(view) }));

  // 停点只记录一段实际用时。一个专项分几次保存，分母和完成数都只算一项。
  const completed = plan.tasks.filter(t => t.status === "completed" && !t.contentRef?.resume);
  const activeTasks = tasks.filter(({ task, canonicalDuplicate }) =>
    !canonicalDuplicate && (task.status === "pending" || task.status === "in_progress")
  );
  const totalCount = completed.length + activeTasks.length + tasks.filter(t => t.waitingToResume).length;

  /*
   * ── 分钟数聚合必须用**有效分钟数**，不是 `task.estimatedMinutes`（F8）──
   *
   * `task.estimatedMinutes` 是**历史行里存的原始值**。对一条被投影过的阅读任务
   * 来说，那个数字属于早已作废的合成素材（例如 12 分钟），而它今天实际是
   * 另一个大题（例如 7 分钟）。若聚合继续读原始值，同一个任务会同时
   * 以两个数字出现（CTA 说 7、配比说 12），页面自相矛盾。
   *
   * 因此下面全部经由 `effectiveMinutesOf`：
   * - 可执行的投影阅读任务 → 真实目标的排练预算；
   * - 其余任务 → 任务自身时长；
   * - 不可用的投影阅读任务 → **不计入**（它今天不是可执行工作量）；
   * - 历史已完成的合成任务 → **不计入**（它不是今天的活）。
   *
   * `completedMinutes` 是唯一例外：它表达"**已经做掉**了多少分钟"，
   * 因此用具历史真实性的 `displayMinutes`（一条已完成的历史任务确实花过
   * 那段时间），而不是"可执行工作量"。`displayMinutes` 为 null 时记 0。
   */
  const sumEffective = (predicate: (view: TodayTaskView) => boolean): number =>
    tasks.reduce((sum, view) => {
      if (!predicate(view)) return sum;
      return sum + (view.effectiveMinutes ?? 0);
    }, 0);

  const completedMinutes = tasks.reduce(
    (sum, view) =>
      view.task.status === "completed" ? sum + (view.displayMinutes ?? 0) : sum,
    0,
  );
  const plannedMinutes = sumEffective((view) => view.task.status !== "skipped");

  /*
   * 主导之外的阅读入口是否已被占用。
   *
   * 判据是"活跃任务里是否存在一条指向 canonical 真实真题目标的阅读任务"。
   * 只看**未完成且非重复**的任务：一条已完成的阅读任务不该阻止今天的
   * "随时可做"入口，而重复项本来就不会渲染成独立入口。
   */
  const hasPrimaryReadingTarget = tasks.some(
    (view) =>
      view.isRealPaperReading &&
      view.canonicalKey !== null &&
      !view.canonicalDuplicate &&
      (view.task.status === "pending" || view.task.status === "in_progress") &&
      view.contentReady,
  );

  const regular = availability.minutes;
  const dueReviews = repos.review.getDueItems(profileId, date);
  const activity = repos.records.getActivity(profileId, 7, date);
  const online = new Map(repos.expert.readingActivity(profileId, addDays(date, -6), date)
    .map(day => [day.date, day.minutes]));

  const warnings = [...plan.warnings];
  /*
   * 顺延量同样用有效分钟数（F8）：它表达"今天放不下、要顺延多少分钟"，
   * 因此不能被一条不可执行的投影阅读任务的历史时长污染。
   */
  const deferred = tasks.reduce(
    (sum, view) =>
      view.task.status === "pending" && view.task.priority === "optional" && plan.availableMinutes < 60
        ? sum + (view.effectiveMinutes ?? 0)
        : sum,
    0,
  );

  const remainingMinutes = plan.availableMinutes - completedMinutes;
  if (plan.availableMinutes > 0 && plannedMinutes > plan.availableMinutes && activeTasks.some(v => v.task.status === "in_progress")) {
    warnings.push("已保留进行中的练习，今天不加新任务。可以按实际时间分次完成。");
  } else if (plan.availableMinutes > 0 && remainingMinutes < 5 && activeTasks.length > 0) {
    warnings.push("今天的计划时间已经用满，剩余任务可以顺延到明天。");
  }

  return {
    date,
    cyclePause: cyclePauseOn(repos, profileId, date),
    examDate,
    daysRemaining: daysUntil(date, examDate),
    examCountdownActive: Boolean(goal && !preferences.examCountdownPaused && goal.examDate >= date),
    targetScore: goal?.targetScore ?? 550,
    examName: goal?.examName ?? "CET-6",
    availableMinutes: plan.availableMinutes,
    plannedMinutes,
    completedMinutes,
    completedCount: completed.length,
    parkedCount: plan.tasks.length - visible.length,
    totalCount,
    progress: totalCount === 0 ? 0 : completed.length / totalCount,
    tasks,
    nextTask:
      activeTasks.find((t) => t.task.status === "in_progress" && t.contentReady) ??
      activeTasks.find((t) => t.task.status === "pending" && t.contentReady) ??
      null,
    warnings,
    notes: plan.notes,
    isShortDay: plan.availableMinutes <= 30 && plan.availableMinutes < regular,
    regularMinutes: regular,
    restReason: plan.availableMinutes === 0 ? availability.restReason ?? "no-time" : null,
    dueReviewCount: dueReviews.length,
    hasDiagnostic: Boolean(profile?.basedOnDiagnosticId),
    recentActivity: activity.map((a) => ({
      date: a.date,
      minutes: a.minutes + (online.get(a.date) ?? 0),
      tasksCompleted: a.tasksCompleted,
    })),
    deferredMinutes: deferred,
    hasPrimaryReadingTarget,
  };
}

/** 用户调整今天可用时间 → 重排计划。这是"适应现实生活"的核心操作。 */
export function setAvailableMinutes(
  repos: Repositories,
  profileId: string,
  minutes: number | null,
  date: string = todayISO(),
  expected?: { date: string; minutes: number },
): { ok: true; plan: DailyPlan } | { ok: false; error: string } {
  if (!isISODate(date) || repos.learner.getProfile()?.id !== profileId) {
    return { ok: false, error: "请先确认当前学习者和日期。" };
  }
  const parsed = availableMinutesSchema.nullable().safeParse(minutes);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "时间无效" };
  }
  const availability = studyAvailability(date, studyPreferencesFor(repos, profileId));
  if (parsed.data !== null && parsed.data > 0 && availability.restReason === "lunar-new-year") {
    return { ok: false, error: "春节初一是休息日，今日计划会从下个学习日接着排。" };
  }
  return repos.transaction(() => {
    if (expected && (expected.date !== date || repos.plan.getPlan(profileId, date)?.availableMinutes !== expected.minutes)) {
      return { ok: false as const, error: "日期或今天的可用时间已变化，请刷新后再调整。" };
    }
    const plan = ensurePlan(repos, profileId, date, {
      availableMinutes: parsed.data,
      force: true,
      generatedBy: "deterministic_planner",
    });
    return { ok: true as const, plan };
  });
}

/** 把今天未完成的非核心任务顺延到明天的计划里。 */
export function deferRemainingTasks(
  repos: Repositories,
  profileId: string,
  date: string,
): { ok: true; moved: number } {
  const plan = repos.plan.getPlan(profileId, date);
  if (!plan) return { ok: true, moved: 0 };
  const remaining = plan.tasks.filter((t) => t.status === "pending");
  for (const task of remaining) {
    repos.plan.updateTaskStatus(task.id, "skipped", nowISO());
  }
  return { ok: true, moved: remaining.length };
}
