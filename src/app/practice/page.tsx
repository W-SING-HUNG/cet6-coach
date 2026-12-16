import { CoachPick } from "@/components/coach-pick";
import { coachHome } from "@/services/coach";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  Coffee,
  FileStack,
  ListChecks,
  BookOpenCheck,
  Headphones,
  Languages,
  LibraryBig,
  Lock,
  PenLine,
  Play,
} from "lucide-react";
import { getRepositories } from "@/repositories/sqlite";
import { getOnboardingState } from "@/services/onboarding";
import { getTodayView, plannedTaskHref } from "@/services/plan";
import { getPaperLibrary } from "@/services/papers";
import { listAllReadingTargets } from "@/services/expert-training";
import { contentRepository } from "@/content";
import { todayISO } from "@/lib/date";
import {
  PAPER_FRESHNESS_LABELS,
  isPaperEligibleForStrictMock,
} from "@/domain/paper-freshness";
import { isPaperReservedForMock, isPaperStartableForPractice } from "@/domain/paper";
import { PageHeader, Panel } from "@/components/ui/panel";
import { PaperGuide, TrackLinks } from "./library-ui";
import { minutesLabel } from "@/lib/utils";

export const metadata = { title: "练习" };
export const dynamic = "force-dynamic";

const resourceLink = "inline-flex min-h-11 items-center gap-2 rounded-sm border border-edge bg-surface-raised px-3.5 text-sm font-medium text-content transition-colors hover:border-accent/40 hover:text-accent";

/** 当天计划和自选短课各有入口。真题区只呈现训练池可用的题组。 */
export default async function PracticePage() {
  const repos = getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const today = todayISO();
  const view = getTodayView(repos, state.profile.id, today);
  const library = getPaperLibrary(repos, state.profile.id);
  const readingTargets = listAllReadingTargets(repos, state.profile.id);
  const readings = contentRepository.listReadingPassages();
  const vocab = contentRepository.listVocabularySets();
  const translations = contentRepository.listTranslationPrompts();
  const writings = contentRepository.listWritingPrompts();
  const listening = contentRepository.listListeningPending();

  const pendingTasks = view.tasks.filter((t) => t.task.status === "pending" || t.task.status === "in_progress");
  /*
   * 训练池归属必须走**领域层唯一谓词**，不要写 `pool === "training"`。
   * 页面各自比较字符串正是"保留卷在某一页仍能开始训练"那类缺口的来源。
   */
  const trainable = readingTargets.filter((paper) => isPaperStartableForPractice(paper));
  const reserved = readingTargets.filter((paper) => isPaperReservedForMock(paper));

  const home = coachHome(repos, state.profile.id, today, state.skillProfile);
  const cycle = repos.studyCycles.getLatest(state.profile.id);
  const RestIcon = view.restReason ? Coffee : ListChecks;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="练习"
        lead="选一节短课学方法，或用真题独立练习。"
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/practice/courses" className={resourceLink}>
              <BookOpenCheck aria-hidden className="size-4 text-accent" />课程材料
            </Link>
            <Link href="/practice/papers" className={resourceLink}>
              <LibraryBig aria-hidden className="size-4 text-accent" />浏览真题
            </Link>
          </div>
        }
      />
      <div className="space-y-3">
        <CoachPick home={home} source="practice" />
        <TrackLinks home={home} />
        <p className="text-[13px] leading-relaxed text-content-soft">
          每课 6 道例题。先看讲解，隔天换题复练。
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="planned-heading">
            <h2 id="planned-heading" className="mb-3 flex flex-wrap items-center gap-2 text-lg font-semibold text-content">
              <CalendarDays className="size-5 text-accent" aria-hidden />今天计划里的训练
              {pendingTasks.length > 0 ? (
                <span className="ml-auto text-sm font-normal text-content-soft">待练 {pendingTasks.length} 项</span>
              ) : null}
            </h2>
            {pendingTasks.length === 0 ? (
              <Panel as="div" className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-warn-soft text-warn">
                  <RestIcon aria-hidden className="size-5" />
                </span>
                <div className="min-w-0 flex-[1_1_12rem]">
                  <p className="font-semibold text-content">
                    {view.restReason ? "今天休息" : view.completedCount ? "今天的训练已全部完成" : "今天没有待做的练习"}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-content-soft">
                    {view.cyclePause ? "可以查看阶段计划，或在这里自选练习。" : "已完成的训练可以在进度页查看。"}
                  </p>
                </div>
                <Link href={view.cyclePause ? "/plan" : "/today"} className={resourceLink}>
                  {view.cyclePause ? "查看阶段计划" : "返回今日"}
                </Link>
              </Panel>
            ) : (
              <ul className="overflow-hidden rounded-lg border border-edge bg-surface-raised">
                {pendingTasks.map((item, index) => (
                  <li
                    key={item.task.id}
                    className={`flex items-center justify-between gap-3 px-4 py-4 transition-colors hover:bg-surface ${
                      index !== pendingTasks.length - 1 ? "border-b border-edge" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      {/*
                        标题/时长用**投影后**的字段（F7），不是 `task.title` /
                        `task.estimatedMinutes`。

                        历史合成阅读任务在 Today 上已经被投影成真实真题目标；
                        若这里继续读原始字段，同一条任务在 /practice 上会显示成
                        「阅读训练 12 分钟」—— 而点下去的其实是某个真题大题。
                        同一个数据源，两页不能说两套话。
                      */}
                      <p className="text-[14px] font-medium text-content">{item.displayTitle}</p>
                      <p className="mt-0.5 text-[12px] text-content-faint">
                        {item.task.priority === "core"
                          ? "核心"
                          : item.task.priority === "recommended"
                            ? "推荐"
                            : "可选"}
                        {/* 没有可信时长时只显示优先级与来源，不编造数字 */}
                        {item.displayMinutes !== null ? (
                          <> · {minutesLabel(item.displayMinutes)}</>
                        ) : null}
                        {item.isRealPaperReading ? " · 真实历年真题" : ""}
                      </p>
                      {!item.contentReady && item.contentPendingReason ? (
                        <p className="mt-1.5 max-w-2xl text-[12px] leading-relaxed text-warn">
                          {item.contentPendingReason}
                        </p>
                      ) : null}
                    </div>
                    {/*
                      动作的唯一裁决顺序（与 Today 一致）：
                      1. 不可执行 → 说明状态，不给 CTA（含不可用的投影阅读任务）
                      2. 同一 canonical 目标已被更优先的一条占用 → 不给第二个 CTA
                      3. 否则给一个指向 canonical 目标的入口
                    */}
                    {!item.contentReady ? (
                      <span className="shrink-0 rounded-sm border border-warn/25 bg-warn-soft px-2 py-1 text-[11px] text-warn">
                        不可用
                      </span>
                    ) : item.canonicalDuplicate ? (
                      <span className="shrink-0 rounded-sm border border-edge-strong bg-surface px-2 py-1 text-[11px] text-content-faint">
                        与上一条同一部分
                      </span>
                    ) : (
                      <Link
                        href={plannedTaskHref(item)}
                        className="group inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm bg-accent-soft px-3 text-sm font-medium text-accent transition-colors hover:bg-accent hover:text-surface-raised"
                      >
                        {item.task.status === "in_progress" ? "继续" : "开始"}
                        <span className="sr-only">{item.displayTitle}</span>
                        <ArrowRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="trainable-heading">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="trainable-heading" className="flex items-center gap-2 text-lg font-semibold text-content">
                <FileStack className="size-5 text-accent" aria-hidden />真题库
              </h2>
              <p className="text-sm text-content-soft">
                共 <span className="tabular">{library.counts.total} 份</span> · 可训练阅读大题 {trainable.reduce((sum, paper) => sum + paper.targets.length, 0)} 个
              </p>
            </div>
            {trainable.length === 0 ? (
              <Panel as="div" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 flex-[1_1_14rem]">
                  <p className="font-semibold text-content">
                    {library.counts.total === 0 ? "还没有导入真题" : "训练池里还没有可训练的阅读大题"}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-content-soft">
                    {library.counts.total === 0
                      ? "将规范的试卷包导入本机后，就能在这里练习阅读。"
                      : "请检查试卷是否设为模考保留、是否含可训练的阅读大题。"}
                  </p>
                </div>
                <Link href="/practice/papers" className={resourceLink}>
                  {library.counts.total === 0 ? "查看导入步骤" : "查看试卷"}
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              </Panel>
            ) : (
              <div className="flex flex-col gap-4">
                {trainable.map((paper) => (
                  <PaperTrainBlock key={paper.paperId} paper={paper} />
                ))}
              </div>
            )}
          </section>

          {reserved.length > 0 ? (
            <section aria-labelledby="reserved-heading">
              <h2
                id="reserved-heading"
                className="mb-3 text-[15px] font-semibold tracking-tight text-content"
              >
                模考保留
              </h2>
              <div className="rounded-md border border-warn/25 bg-warn-soft px-4 py-3.5">
                <p className="flex items-start gap-2 text-[13px] leading-relaxed text-content-soft">
                  <Lock className="mt-0.5 size-4 shrink-0 text-warn" />
                  <span>下列试卷已被设为「模考保留」，暂时关闭训练入口。</span>
                </p>
                <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-warn/20 pt-3">
                  {reserved.map((paper) => {
                    /*
                     * ── 保留 ≠ 尚未接触（Invariant 3）──
                     *
                     * 一份保留卷可能已经在课程材料中接触过其中内容。
                     * 那**不改变**它"不提供训练入口"这一策略结论（池归属没变），
                     * 但它改变了"这是一份没见过的卷子"这个隐含承诺 ——
                     * 因此必须在这里如实标注，否则用户会带着错误的预设去用它做严格模考。
                     */
                    const freshness = library.freshness?.get(paper.paperId) ?? null;
                    const stillFresh = freshness === null || isPaperEligibleForStrictMock(freshness);
                    return (
                      <li key={paper.paperId} className="text-[12.5px] text-content-soft">
                        {paper.paperTitle}
                        <span className="ml-2 text-content-faint">
                          {paper.targets.length} 个阅读大题保留
                        </span>
                        {!stillFresh ? (
                          <span className="ml-2 text-warn">
                            · {PAPER_FRESHNESS_LABELS[freshness.state]}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {library.freshnessCounts.exposed > 0 || library.freshnessCounts.uncertain > 0 ? (
                  <p className="mt-3 border-t border-warn/20 pt-3 text-[12px] leading-relaxed text-content-soft">
                    标注「{PAPER_FRESHNESS_LABELS.exposed}」或「{PAPER_FRESHNESS_LABELS.uncertain}」
                    的试卷适合分项练习。标记仅反映课程接触记录，答题表现按实际作答统计。整卷验收请另选新卷。
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}

        </div>
        <aside aria-label="自备与内置材料" className="min-w-0 space-y-6">
          <PaperGuide cycle={cycle} today={today} />
          <section aria-labelledby="library-heading">
            <h2
              id="library-heading"
              className="mb-3 text-[15px] font-semibold tracking-tight text-content"
            >
              原创练习素材
            </h2>
            <details className="group rounded-lg border border-edge bg-surface-raised">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-content hover:text-accent">
                <span>查看素材清单 · 共 {readings.length + translations.length + writings.length + vocab.length} 项</span>
                <ChevronDown aria-hidden className="size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform" />
              </summary>
              <div className="grid gap-x-6 gap-y-4 border-t border-edge px-4 py-4 sm:grid-cols-2 lg:grid-cols-1">
                <ContentGroup
                  icon={<BookOpenCheck className="size-4" />}
                  title="阅读"
                  total={readings.length}
                  unit="篇"
                  items={readings.map((r) => ({
                    id: r.id,
                    title: r.title,
                    meta: `${r.wordCount} 词 · ${r.questions.length} 题`,
                  }))}
                />
                <ContentGroup
                  icon={<Languages className="size-4" />}
                  title="翻译"
                  total={translations.length}
                  unit="题"
                  items={translations.map((t) => ({
                    id: t.id,
                    title: t.title,
                    meta: `${t.keyPoints.length} 个关键信息点`,
                  }))}
                />
                <ContentGroup
                  icon={<PenLine className="size-4" />}
                  title="写作"
                  total={writings.length}
                  unit="题"
                  items={writings.map((w) => ({ id: w.id, title: w.title, meta: `${w.minWords}-${w.maxWords} 词` }))}
                />
                <ContentGroup
                  icon={<BookOpenCheck className="size-4" />}
                  title="词汇"
                  total={vocab.length}
                  unit="组"
                  items={vocab.map((v) => ({ id: v.id, title: v.title, meta: `${v.entries.length} 个词` }))}
                />
              </div>
            </details>
          </section>

          <section aria-labelledby="listening-heading">
            <h2
              id="listening-heading"
              className="mb-1.5 text-[15px] font-semibold tracking-tight text-content"
            >
              听力素材（待补）
            </h2>
            <p className="mb-3 max-w-3xl text-[13px] leading-relaxed text-content-soft">
              内置练习暂缺真题原声。练习时请使用自备试卷的配套录音。
            </p>
            <details className="group rounded-lg border border-edge bg-surface-raised">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-content hover:text-accent">
                查看所需材料
                <ChevronDown aria-hidden className="size-4 group-open:rotate-180 motion-safe:transition-transform" />
              </summary>
              <div className="grid gap-2.5 border-t border-edge p-3">
                {listening.map((item) => (
                  <Panel key={item.id} className="border-warn/25 bg-warn-soft">
                    <div className="flex items-start gap-3">
                      <Headphones className="mt-0.5 size-4 shrink-0 text-warn" />
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-content">{item.title}</p>
                        <p className="mt-1 text-[13px] leading-relaxed text-content-soft">{item.reason}</p>
                        <ul className="mt-2 space-y-0.5 text-[12px] text-content-soft">
                          {item.requiredAssets.map((asset) => (
                            <li key={asset}>· {asset}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </Panel>
                ))}
              </div>
            </details>
          </section>
        </aside>
      </div>
    </div>
  );
}

/** 一份可训练试卷：列出它的每个阅读大题及其真实状态与唯一动作。 */
function PaperTrainBlock({
  paper,
}: {
  paper: {
    paperId: string;
    paperTitle: string;
    sourceKind: string;
    targets: Array<{
      sectionId: string;
      label: string;
      questionCount: number;
      groupCount: number;
      firstNumber: number | null;
      lastNumber: number | null;
      lastRun: { status: string; submittedAt?: string | null } | null;
    }>;
  };
}) {
  return (
    <article className="overflow-hidden rounded-lg border border-edge bg-surface-raised">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-edge px-4 py-3">
        <h3 className="text-[15px] font-semibold text-content">{paper.paperTitle}</h3>
        <span className="text-[12px] text-content-faint">{paper.targets.length} 个可训练大题</span>
        {/* 来源类型必须可见：真题与夹具/示例包绝不能长得一样 */}
        {paper.sourceKind !== "real_past_paper" ? (
          <span className="rounded-sm border border-danger/30 bg-danger-soft px-1.5 py-0.5 text-[11px] font-medium text-danger">
            非真题来源
          </span>
        ) : null}
      </div>

      <ul>
        {paper.targets.map((target, index) => {
          const inProgress = target.lastRun?.status === "in_progress";
          const completed = target.lastRun?.status === "completed";
          return (
            <li
              key={target.sectionId}
              className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 ${
                index !== paper.targets.length - 1 ? "border-b border-edge" : ""
              }`}
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-medium text-content">
                  {target.label}
                  <StatusChip inProgress={inProgress} completed={completed} />
                </p>
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-content-faint">
                  <span className="tabular">
                    {target.questionCount} 题 · {target.groupCount} 组
                  </span>
                  {target.firstNumber !== null && target.lastNumber !== null ? (
                    <span className="tabular">
                      第 {target.firstNumber}–{target.lastNumber} 题
                    </span>
                  ) : null}
                </p>
              </div>

              <Link
                href={`/practice/papers/${paper.paperId}/train/${target.sectionId}`}
                className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-sm border border-accent bg-surface-raised px-3.5 text-[13px] font-medium text-accent transition-colors hover:bg-accent hover:text-surface-raised"
              >
                <Play className="size-3.5" />
                {inProgress ? "继续训练" : completed ? "看结果 / 再练一次" : "开始训练"}
              </Link>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

/** 状态不只靠颜色：文字 + 图标同时表达。 */
function StatusChip({ inProgress, completed }: { inProgress: boolean; completed: boolean }) {
  if (inProgress) {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-accent/30 bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
        <Play className="size-3" />
        进行中
      </span>
    );
  }
  if (completed) {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-succ/30 bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
        <ArrowRight className="size-3" />
        已完成
      </span>
    );
  }
  return (
    <span className="rounded-sm border border-edge-strong bg-surface px-1.5 py-0.5 text-[11px] text-content-faint">
      未开始
    </span>
  );
}

function ContentGroup({
  icon,
  title,
  total,
  unit,
  items,
}: {
  icon: React.ReactNode;
  title: string;
  total: number;
  unit: string;
  items: Array<{ id: string; title: string; meta: string }>;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="text-content-faint">{icon}</span>
        <h3 className="text-[13.5px] font-medium text-content">{title}</h3>
        <span className="tabular ml-auto font-mono text-[11px] text-content-faint">
          {total} {unit}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-[13px] text-content-faint">暂无内容。</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {items.map((item) => (
            <li key={item.id} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 break-words text-[13px] text-content-soft">{item.title}</span>
              <span className="shrink-0 font-mono text-[11px] text-content-faint">{item.meta}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
