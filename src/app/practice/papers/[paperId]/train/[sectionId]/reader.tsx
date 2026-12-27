"use client";

import { FlagButton } from "@/components/exercise/question-map";
import { QuestionHeading, QuestionSheet } from "@/components/exercise/workspace";
import { Brand } from "@/components/nav/brand";
import { ReadingTabs } from "@/components/exercise/reading-desk";
import { ProgressFill } from "@/components/ui/progress-fill";
import { sessionArgs, storageScope } from "@/lib/study-session";
import styles from "@/app/practice/exercise.module.css";

import { StudySessionField } from "@/components/study-session-field";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  MinusCircle,
  RotateCcw,
  Send,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/states";
import { cn, minutesLabel } from "@/lib/client-utils";
import { TimerControl, useStudyTimer, type StudyTimer } from "@/components/study-timer";
import { studyMinutes } from "@/domain/study-clock";
import { ReadingClues } from "@/components/reading-clues";
import { readingMethods } from "@/domain/coach";
import { readingTrainingHref } from "@/domain/reading-target";
import {
  startReadingRunAction,
  submitReadingRunAction,
} from "@/app/practice/papers/train-actions";
import type {
  ReadingTrainingResult,
  ReadingTrainingSession,
  TrainingQuestionView,
} from "@/services/expert-training";
import { useTrainingSession } from "./use-training-session";
import { QuestionNavigator, type NavigatorEntry } from "./question-navigator";
import { SubmitDialog } from "./submit-dialog";
import { CarefulReadingPanel, MatchingPanel, BankedClozePanel } from "./question-kinds";
import { StimulusPane } from "./stimulus-pane";

/** 作答期间只显示题面。判分由服务端完成，标记、排除及阅读位置仅在本地使用。 */
type Phase = "answering" | "submitting" | "error";

export function Reader({
  paperId,
  sectionId,
  session,
  taskId,
}: {
  paperId: string;
  sectionId: string;
  session: ReadingTrainingSession;
  taskId?: string;
}) {
  const router = useRouter();

  /**
   * 题目按**真实题序**展平（跨组保持顺序）。
   * 一次一题的导航、题号、进度都以这个序列为准。
   */
  const allQuestions = useMemo(
    () => session.groups.flatMap((group) => group.questions),
    [session.groups],
  );
  const questionCount = allQuestions.length;

  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("answering");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [submitOpen, setSubmitOpen] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(1);
  /** 移动端分段：材料还是题目。桌面端忽略。 */
  const [mobilePane, setMobilePane] = useState<"material" | "question">("question");

  // 手机端原文和题目共用窗口滚动，隐藏某一面前要先记住位置。
  const paneScroll = useRef<{ material: number; question: number }>({
    material: 0,
    question: 0,
  });
  /** 待恢复的目标位置；`null` 表示当前不需要恢复。 */
  const paneRestore = useRef<number | null>(null);

  const switchMobilePane = useCallback(
    (next: "material" | "question") => {
      if (mobilePane === next) return;
      // ① 在隐藏当前面**之前**记录它的滚动位置
      paneScroll.current[mobilePane] = window.scrollY;
      // ② 记下目标面要恢复的位置，交给恢复 effect 处理
      paneRestore.current = paneScroll.current[next];
      setMobilePane(next);
    },
    [mobilePane],
  );

  useLayoutEffect(() => {
    const target = paneRestore.current;
    paneRestore.current = null;
    if (target === null) return;
    window.scrollTo({ top: target, behavior: "instant" as ScrollBehavior });
  }, [mobilePane]);

  const api = useTrainingSession(session.run.id);
  const result = session.result;
  const isDone = result !== null;
  const submitting = phase === "submitting";

  const timer = useStudyTimer(session.run.id, "reading", !isDone);
  const positionKey = "summit-six:position:" + (storageScope() ? storageScope() + ":" : "") + session.run.id;
  useEffect(() => {
    if (isDone) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(positionKey) || "null");
      if (!saved || !Number.isInteger(saved.index) || saved.index < 0 || saved.index >= questionCount) return;
      const frame = requestAnimationFrame(() => {
        setIndex(saved.index);
        paneScroll.current.material = Number(saved.material) || 0;
        paneScroll.current.question = Number(saved.question) || 0;
        const article = document.querySelector<HTMLElement>("[data-material-scroll]");
        if (article) article.scrollTop = Number(saved.desktop) || 0;
        if (saved.pane === "material") {
          paneRestore.current = paneScroll.current.material;
          setMobilePane("material");
        } else if (saved.question) window.scrollTo({ top: paneScroll.current.question, behavior: "instant" });
      });
      return () => cancelAnimationFrame(frame);
    } catch { /* 临时存储不可用时仍可作答 */ }
  }, [isDone, positionKey, questionCount]);

  useEffect(() => {
    if (isDone || submitting) return;
    const article = document.querySelector<HTMLElement>("[data-material-scroll]");
    function remember() {
      try {
        const state = { index, pane: mobilePane, ...paneScroll.current, [mobilePane]: window.scrollY, desktop: article?.scrollTop };
        sessionStorage.setItem(positionKey, JSON.stringify(state));
      } catch { /* 仅作本标签页的阅读定位 */ }
    }
    window.addEventListener("pagehide", remember);
    window.addEventListener("beforeunload", remember);
    const delay = window.setTimeout(remember, 160);
    return () => {
      window.removeEventListener("pagehide", remember);
      window.removeEventListener("beforeunload", remember);
      window.clearTimeout(delay);
    };
  }, [index, mobilePane, positionKey, isDone, submitting]);

  const current = allQuestions[Math.min(index, Math.max(0, questionCount - 1))] ?? null;

  const navigatorEntries: NavigatorEntry[] = useMemo(
    () =>
      allQuestions.map((question, position) => ({
        questionId: question.id,
        number: question.number,
        index: position,
        answered: api.answeredIds.has(question.id),
        marked: api.markedIds.has(question.id),
      })),
    [allQuestions, api.answeredIds, api.markedIds],
  );

  const questionScroll = useRef<HTMLDivElement>(null);
  const articlePositions = useRef(new Map<string, number>());
  const groupIds = useMemo(() => session.groups.flatMap(group =>
    group.questions.map(() => group.id)), [session.groups]);

  const goTo = useCallback((next: number) => {
    if (!questionCount || submitting) return;
    const target = Math.max(0, Math.min(questionCount - 1, next));
    setIndex(target);
    if (isDone || target === index) return;

    // 同一篇文章翻题保留阅读位置。切换文章时，分别记住每篇读到了哪里。
    const fromArticle = mobilePane === "material";
    const materialTop = fromArticle ? window.scrollY : paneScroll.current.material;
    articlePositions.current.set(groupIds[index], materialTop);
    paneScroll.current.material = articlePositions.current.get(groupIds[target]) ?? 0;
    paneScroll.current.question = 0;
    if (fromArticle) {
      paneRestore.current = 0;
      setMobilePane("question");
    }
    requestAnimationFrame(() => {
      const scroll = questionScroll.current;
      if (!scroll) return;
      scroll.scrollTop = 0;
      if (window.scrollY) window.scrollTo({ top: 0, behavior: "instant" });
      scroll.querySelector("h2")?.focus({ preventScroll: true });
    });
  }, [questionCount, submitting, isDone, index, mobilePane, groupIds]);

  /**
   * 当前题所属的**材料组**。
   * 题型需要的结构（段落标号、词库）挂在这个组上，而不是在题目上 ——
   * 因为 10 个空共享同一篇文章与同一个词库（见 `PaperGroup` 的模型说明）。
   */
  const groupOf = useCallback(
    (question: TrainingQuestionView | null) =>
      question === null
        ? null
        : (session.groups.find((group) =>
            group.questions.some((item) => item.id === question.id),
          ) ?? null),
    [session.groups],
  );

  /**
   * 已被**其它**空占用的词。
   *
   * 这是真实规则（每词至多使用一次），因此界面上要让它们明显不可选 ——
   * 但**仍然允许点选**：学习者可能发现自己填错了、需要把词挪过来。
   * 硬性禁用会制造一个无法从界面纠正的状态。
   */
  const usedWordsFor = useCallback(
    (question: TrainingQuestionView | null) => {
      const group = groupOf(question);
      if (!group || question === null) return [];
      return group.questions
        .filter((item) => item.id !== question.id)
        .map((item) => api.state.values[item.id] ?? "")
        .filter((word) => word.trim() !== "");
    },
    [groupOf, api.state.values],
  );

  /**
   * 当前空所在题组里的**全部兄弟姐妹 id**（含自己）。
   *
   * 这是选词填空"每词至多使用一次"的**作用域**：词库在题组上，
   * 因此唯一性判定也只能在题组内 —— 跨题组比较会把两份不同文章的词库
   * 混成一套，那既不符合真实题型，也会误清别的组里的作答。
   */
  const siblingIdsFor = useCallback(
    (question: TrainingQuestionView | null) =>
      groupOf(question)?.questions.map((item) => item.id) ?? [],
    [groupOf],
  );

  /**
   * 键盘：← / → 翻题，Esc 由各弹层自行处理。
   * 刻意**不**在输入框内劫持方向键 —— 那会破坏文本编辑与画面阅读。
   */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (submitOpen || isDone) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable ||
          target?.closest('[role="dialog"]') || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goTo(index - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goTo(index + 1);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goTo, index, submitOpen, isDone]);

  function handleSubmit(confirmedMinutes?: number) {
    if (isDone || submitting) return;
    setError(null);
    setSubmitOpen(false);
    setPhase("submitting");

    startTransition(async () => {
      const response = await submitReadingRunAction({
        paperId,
        sectionId,
        runId: session.run.id,
        taskId,
        responses: allQuestions.map((question) => ({
          questionId: question.id,
          value: api.state.values[question.id] ?? null,
        })),
        elapsedSeconds,
        confirmedMinutes,
        // 只上报"改过答案"的题。标记与排除**不在这里** —— 它们不是证据。
        changedQuestionIds: api.state.changed,
      }, ...sessionArgs()).catch(() => ({
        ok: false as const,
        error: "暂时无法确认结果。作答仍在本页，连接恢复后可再次交卷。",
      }));

      if (!response.ok) {
        setError(response.error);
        setPhase("error");
        return;
      }

      await timer.clear();
      try { sessionStorage.removeItem(positionKey); } catch { /* 可选缓存 */ }
      api.reset();
      setPhase("answering");
      if (taskId) {
        // 交卷后回到结果地址。整组留空时，计划任务仍可从 Today 重新开始。
        router.replace(readingTrainingHref(paperId, sectionId), { scroll: false });
      } else {
        router.refresh();
      }
    });
  }

  if (questionCount === 0) {
    return (
      <div className="p-6">
        <Notice tone="warn" title="这一部分没有可作答的题目">
          内容包里的这个大题没有题目，因此无法开始作答。
        </Notice>
      </div>
    );
  }

  return (
    <div
      className="flex min-h-dvh flex-col bg-surface"
      style={{ ["--workspace-header-height" as string]: "3.5rem" }}
    >
      <TrainingHeader
        timer={timer}
        session={session}
        result={result}
        total={questionCount}
        answered={result ? result.summary.correct + result.summary.incorrect : api.answeredCount}
        paperId={paperId}
        navigatorSlot={
          <QuestionNavigator
            entries={navigatorEntries}
            currentIndex={index}
            mode={isDone ? "review" : "answering"}
            results={result?.questions ?? null}
            onSelect={(next) => {
              if (next === index) switchMobilePane("question");
              else goTo(next);
            }}
          />
        }
        markedCount={api.markedIds.size}
      />

      {isDone ? (
        <ReviewWorkspace
          result={result}
          session={session}
          index={index}
          onNavigate={goTo}
          paperId={paperId}
          sectionId={sectionId}
        />
      ) : (
        <>
          <ReadingTabs value={mobilePane} select={switchMobilePane} />

          <div className="flex min-h-0 flex-1 flex-col lg:workspace-height lg:flex-none lg:flex-row">
            {/* ── 材料栏 ──────────────────────────────────────────────
                桌面：独立滚动区。
                移动：整屏切换，与题目互斥显示。 */}
            <section
              id="pane-material"
              aria-label="阅读材料"
              className={cn(
                "min-w-0 bg-surface-raised lg:block lg:w-[54%] lg:shrink-0 lg:border-r lg:border-edge",
                mobilePane === "material" ? "block" : "hidden",
              )}
            >
              <div data-material-scroll tabIndex={0} className="relative px-5 py-5 focus-visible:-outline-offset-4 sm:p-6 lg:h-full lg:scroll-region lg:p-[3vw]">
                <StimulusPane session={session} activeQuestion={current} />
              </div>
            </section>

            {/* ── 作答栏 ──────────────────────────────────────────────
                桌面占 46%，题干与导航条分开滚动。 */}
            <section
              id="pane-question"
              aria-label="作答区"
              className={cn(
                "flex min-w-0 flex-1 flex-col",
                mobilePane === "question" ? "flex" : "hidden lg:flex",
              )}
            >
              <div ref={questionScroll} className="relative min-h-0 flex-1 p-3 sm:p-5 lg:scroll-region lg:p-[2vw]">
                <QuestionFocus
                  key={current.id}
                  question={current}
                  index={index}
                  total={questionCount}
                  value={api.state.values[current.id] ?? null}
                  isMarked={api.markedIds.has(current.id)}
                  eliminated={api.state.eliminated[current.id] ?? []}
                  disabled={submitting}
                  onChoose={api.setValue}
                  onCommit={api.commitValue}
                  onClear={() => api.clearValue(current.id)}
                  onToggleMark={() => api.toggleMark(current.id)}
                  onToggleElimination={(optionId) => api.toggleElimination(current.id, optionId)}
                  /* 题型的**真实结构**来自它所属的材料组，而不是猜测 */
                  paragraphLabels={
                    groupOf(current)?.paragraphs?.map((paragraph) => paragraph.label) ?? []
                  }
                  wordBank={groupOf(current)?.wordBank ?? []}
                  usedElsewhere={usedWordsFor(current)}
                  /* 同一题组内的兄弟空：选词填空的"每词至多一次"作用域就是这个集合 */
                  onAssignExclusive={(word) =>
                    api.assignExclusiveValue(current.id, word, siblingIdsFor(current))
                  }
                  onShowMaterial={() => switchMobilePane("material")}
                />
              </div>

              <QuestionNavBar
                error={error}
                index={index}
                total={questionCount}
                onPrev={() => goTo(index - 1)}
                onNext={() => goTo(index + 1)}
                canSubmit={!submitting && !!timer.minutes}
                submitting={submitting}
                onSubmit={() => {
                  setElapsedSeconds(Math.max(1, timer.elapsed()));
                  setSubmitOpen(true);
                }}
              />
            </section>
          </div>
        </>
      )}

      {submitOpen && !isDone ? (
        <SubmitDialog
          plannedMinutes={taskId && api.answeredCount ? studyMinutes(elapsedSeconds) : undefined}
          total={questionCount}
          answered={api.answeredCount}
          marked={api.markedIds.size}
          unansweredIndexes={allQuestions
            .map((question, position) => ({ question, position }))
            .filter(({ question }) => !api.answeredIds.has(question.id))
            .map(({ question, position }) => ({ position, number: question.number }))}
          pending={pending && submitting}
          onJump={(position) => {
            if (position === index) switchMobilePane("question");
            else goTo(position);
            /*
             * 跳转后必须**关闭弹层**。
             * 弹层的语义是"确认交卷"，而点击题号表达的是"我还没答完，先去答它"——
             * 这是两个相反的决定。留着弹层会让学习者以为还得再点一次确认，
             * 或者误以为跳转没生效（题面被弹层盖住）。
             */
            setSubmitOpen(false);
          }}
          onCancel={() => setSubmitOpen(false)}
          onConfirm={handleSubmit}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 训练头
// ---------------------------------------------------------------------------

/** 训练与回看共用标题栏，移动端保持单行，原文切换紧贴标题栏。 */
function TrainingHeader({
  timer,
  session,
  result,
  total,
  answered,
  paperId,
  navigatorSlot,
  markedCount,
}: {
  session: ReadingTrainingSession;
  result: ReadingTrainingResult | null;
  total: number;
  answered: number;
  paperId: string;
  timer: StudyTimer;
  navigatorSlot: React.ReactNode;
  markedCount: number;
}) {
  const duration = result && resultMinutes(result);
  const progress = total > 0 ? (answered / total) * 100 : 0;

  return (
    <header className="reading-bar sticky top-0 z-30 h-[var(--workspace-header-height)] border-b border-edge bg-surface-raised">
      <div className="flex h-full flex-nowrap items-center gap-1 px-2 min-[360px]:gap-2 sm:gap-3 sm:px-5 lg:px-8">
        <Link
          href={`/practice/papers/${paperId}`}
          onClick={event => {
            if (timer.running && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey)
              void timer.pause();
          }}
          aria-label="离开"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-content hover:bg-surface-sunken"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>

        <Brand className="hidden border-r border-edge-strong pr-5 text-xl lg:inline-flex" />
        <div className="flex min-w-fit flex-1 flex-nowrap items-center gap-2 sm:min-w-0">
          <h1 className="sr-only truncate text-base font-semibold text-content sm:not-sr-only">
            {session.sectionLabel}
          </h1>
          {/*
            会话状态是**真实有用**的信息：它回答
            "我现在是在做新一遍，还是在看上一遍的结果"。
          */}
          <span
            className={cn(
              "shrink-0 whitespace-nowrap rounded-sm border px-1 py-0.5 text-xs font-medium min-[360px]:px-1.5 sm:px-2",
              "border-accent/30 bg-accent-soft text-accent",
            )}
          >
            {result !== null ? "已完成" : "进行中"}
          </span>
          {/* 卷号/日期：低优先级，只在宽屏显示，避免窄屏换行 */}
          <span className="hidden min-w-0 truncate text-sm font-normal text-content-soft xl:inline">
            {session.paperTitle}
          </span>
        </div>

        <div className="reading-controls ml-auto flex min-w-0 items-center gap-1 text-xs text-content-soft min-[360px]:gap-2 sm:gap-3 sm:text-[13px]">
          {!result && <TimerControl timer={timer} />}
          <span
            className="tabular inline-flex shrink-0 items-center gap-1.5 font-medium whitespace-nowrap text-accent"
            aria-live="polite"
            aria-label={`已作答 ${answered} / ${total}`}
          >
            <CheckCircle2 className="hidden size-3.5 sm:block" />
            <span><span className="max-[359px]:sr-only">已作答 </span>{answered} / {total}</span>
          </span>
          {markedCount > 0 ? (
            <span className="tabular hidden items-center gap-1.5 text-warn sm:inline-flex">
              <Bookmark className="size-3.5" />
              标记 {markedCount}
            </span>
          ) : null}
          {duration ? (
            <span className="tabular hidden items-center gap-1.5 lg:inline-flex">
              <Clock className="size-3.5" />
              {minutesLabel(duration)}
            </span>
          ) : null}
          {navigatorSlot}
        </div>
      </div>

      {/*
        进度线**绝对定位**在头部底沿：它因此不参与高度计算，
        头部高度恒等于 `--workspace-header-height`（不会有 2px 累积偏差）。
      */}
      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-surface-sunken" aria-hidden>
        <ProgressFill value={progress} total={100} />
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------
// 当前题
// ---------------------------------------------------------------------------

function QuestionFocus({
  question,
  index,
  total,
  value,
  isMarked,
  eliminated,
  disabled,
  paragraphLabels,
  wordBank,
  usedElsewhere,
  onChoose,
  onCommit,
  onAssignExclusive,
  onClear,
  onToggleMark,
  onToggleElimination,
  onShowMaterial,
}: {
  question: TrainingQuestionView;
  index: number;
  total: number;
  value: string | null;
  isMarked: boolean;
  eliminated: string[];
  disabled: boolean;
  paragraphLabels: string[];
  wordBank: string[];
  usedElsewhere: string[];
  onChoose: (questionId: string, value: string) => void;
  onCommit: (questionId: string, explicitValue?: string) => void;
  onAssignExclusive: (word: string) => void;
  onClear: () => void;
  onToggleMark: () => void;
  onToggleElimination: (optionId: string) => void;
  onShowMaterial: () => void;
}) {
  return (
    <QuestionSheet className={cn(styles.enter, styles.paperQuestion, "mx-auto max-w-[44rem]")}>
      <QuestionHeading meta={<FlagButton marked={isMarked} onClick={onToggleMark} disabled={disabled} />}>
        <h2 tabIndex={-1} aria-live="polite" className="outline-none">第 {question.number ?? index + 1} 题</h2>
        <span className="tabular rounded-md bg-accent-soft px-2 py-1 text-[13px]">{index + 1} / {total}</span>
      </QuestionHeading>
      {question.kind === "mcq" ? (
        <CarefulReadingPanel
          question={question}
          value={value}
          eliminated={eliminated}
          disabled={disabled}
          onChoose={onChoose}
          onCommit={onCommit}
          onToggleElimination={onToggleElimination}
        />
      ) : question.kind === "matching_statement" ? (
        <MatchingPanel
          question={question}
          value={value}
          disabled={disabled}
          paragraphLabels={paragraphLabels}
          onChoose={onChoose}
          onCommit={onCommit}
          onShowMaterial={onShowMaterial}
        />
      ) : (
        <BankedClozePanel
          question={question}
          value={value}
          disabled={disabled}
          wordBank={wordBank}
          usedElsewhere={usedElsewhere}
          /*
            只传一个 `onAssign`：跨空清理由 `assignExclusiveValue`
            在一次状态写入内完成，因此面板**不需要**知道兄弟 id ——
            把作用域细节留在 hook 里，界面层就无法"忘记清理旧持有者"。
          */
          onAssign={onAssignExclusive}
          onClear={onClear}
          onShowMaterial={onShowMaterial}
        />
      )}
    </QuestionSheet>
  );
}

// ---------------------------------------------------------------------------
// 固定导航条
// ---------------------------------------------------------------------------

/**
 * 常驻导航条。
 *
 * 这是"不必滚到页面底部才能翻题"的直接实现：它固定在作答栏底部，
 * 无论题目多长都在拇指/光标可达处。
 * `pb-[env(safe-area-inset-bottom)]` 让移动端的 iPhone 横条不遮住按钮。
 *
 * 回看模式（`mode="review"`）**不出现交卷键** —— 已提交的事实不可再提交，
 * 渲染一个禁用的交卷按钮只会制造"我是不是还能交一次"的疑问。
 */
function QuestionNavBar(
  props:
    | {
        mode?: "answering";
        index: number;
        total: number;
        onPrev: () => void;
        onNext: () => void;
        error: string | null;
        canSubmit: boolean;
        submitting: boolean;
        onSubmit: () => void;
      }
    | {
        mode: "review";
        index: number;
        total: number;
        onPrev: () => void;
        onNext: () => void;
      },
) {
  const { index, total, onPrev, onNext } = props;
  const hasPrev = index > 0;
  const hasNext = index < total - 1;
  const isReview = props.mode === "review";

  return (
    <div className="sticky bottom-0 z-10 border-t border-edge bg-surface-raised pb-[env(safe-area-inset-bottom)] shadow-[0_-3px_14px_rgba(23,55,115,0.04)]">
      {!isReview && props.error && (
        <div className="max-h-[35dvh] overflow-y-auto px-3 pt-2.5 sm:px-5 lg:px-8">
          <Notice tone="danger" title="提交失败">{props.error}</Notice>
        </div>
      )}
      <div className="flex items-center gap-2 px-3 py-2.5 sm:px-5 lg:px-8">
        <Button
          variant="secondary"
          onClick={onPrev}
          disabled={!hasPrev || (!isReview && props.submitting)}
          icon={<ChevronLeft className="size-4" />}
          className="min-h-11 flex-1 gap-1 px-2 sm:flex-none sm:gap-2 sm:px-4"
        >
          上一题
        </Button>

        <Button
          variant={hasNext ? "primary" : "secondary"}
          onClick={onNext}
          disabled={!hasNext || (!isReview && props.submitting)}
          className="min-h-11 flex-1 gap-1 px-2 sm:flex-none sm:gap-2 sm:px-4"
        >
          下一题
          <ChevronRight className="size-4" />
        </Button>


        {!isReview ? (
          <Button
            variant={hasNext ? "secondary" : "primary"}
            onClick={props.onSubmit}
            disabled={!props.canSubmit}
            loading={props.submitting}
            loadingText="判分中…"
            icon={<Send className="size-4" />}
            className="ml-auto min-h-11 px-3 sm:px-4"
          >
            交卷
          </Button>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 回看模式
// ---------------------------------------------------------------------------

function ReviewWorkspace({
  result,
  session,
  index,
  onNavigate,
  paperId,
  sectionId,
}: {
  result: ReadingTrainingResult;
  session: ReadingTrainingSession;
  index: number;
  onNavigate: (next: number) => void;
  paperId: string;
  sectionId: string;
}) {
  const graded = result.questions[index] ?? null;
  const [filter, setFilter] = useState<"all" | "incorrect" | "skipped">("all");

  if (!graded) {
    return (
      <div className="p-6">
        <Notice tone="warn" title="这一题没有结果记录">
          结果里没有第 {index + 1} 题。请用题号导航切换到有记录的题目。
        </Notice>
      </div>
    );
  }

  const group = session.groups.find((item) => item.id === graded.groupId);
  const question = group?.questions.find((item) => item.id === graded.questionId);
  const filteredIndexes = result.questions
    .map((item, position) => ({ item, position }))
    .filter(({ item }) => (filter === "all" ? true : item.outcome === filter))
    .map(({ position }) => position);

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <section
        aria-label="阅读材料"
        id="review-material"
        tabIndex={-1}
        className="order-last min-w-0 scroll-mt-14 border-t border-edge bg-surface-raised lg:order-first lg:w-[54%] lg:shrink-0 lg:border-t-0 lg:border-r"
      >
        <a href="#review-question" className="sticky top-[var(--workspace-header-height)] z-10 flex min-h-11 items-center justify-end gap-1.5 border-b border-edge bg-surface-raised px-4 text-sm font-medium text-accent lg:hidden">
          回到本题 <ArrowUp aria-hidden className="size-4" />
        </a>
        <div data-material-scroll className="lg:workspace-height px-4 py-5 lg:scroll-region lg:px-8 lg:py-6">
          {group && question ? (
            <StimulusPane session={session} activeQuestion={question} />
          ) : <Notice tone="warn">没有找到本题对应的原文。</Notice>}
        </div>
      </section>

      <section aria-label="回看" className="flex min-w-0 flex-1 flex-col">
        <div className="lg:workspace-height min-h-0 flex-1 px-4 py-5 sm:px-6 lg:scroll-region lg:px-8">
          <ReviewSummary result={result} />
          {result.summary.incorrect > 0 ? (
            <Link prefetch={false} href={`/practice/coach/${readingMethods[session.sectionType].id}`}
              className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-accent hover:underline">
              可选原创短课 · {readingMethods[session.sectionType].name}<ArrowRight aria-hidden className="size-4" />
            </Link>
          ) : null}

          {/* 筛选：把注意力导向需要看的部分，而不是"全部重看一遍" */}
          <div className="mt-5 flex flex-wrap items-center gap-1.5">
            <h2 className="mr-1 text-[13px] font-semibold text-content">逐题结果</h2>
            {(
              [
                { key: "all", label: `全部 ${result.summary.total}` },
                { key: "incorrect", label: `错误 ${result.summary.incorrect}` },
                { key: "skipped", label: `未作答 ${result.summary.skipped}` },
              ] as const
            ).map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={filter === option.key}
                onClick={() => {
                  setFilter(option.key);
                  if (option.key !== "all" && graded.outcome !== option.key) {
                    const first = result.questions.findIndex((item) => item.outcome === option.key);
                    if (first >= 0) onNavigate(first);
                  }
                }}
                className={cn(
                  "min-h-11 rounded-sm border px-2.5 py-1.5 text-[13px] font-medium transition-colors",
                  filter === option.key
                    ? "border-accent/35 bg-accent-soft text-accent"
                    : "border-edge-strong bg-surface-raised text-content-soft hover:border-content-faint hover:text-content",
                )}
              >
                {option.label}
              </button>
            ))}
            {filteredIndexes.length > 0 ? (
              <button
                type="button"
                onClick={() => onNavigate(filteredIndexes[0])}
                className="ml-auto inline-flex min-h-11 items-center gap-1 text-[13px] text-accent hover:underline"
              >
                跳到第一题
                <ArrowRight className="size-3.5" />
              </button>
            ) : (
              <span className="ml-auto self-center text-[12px] text-content-faint">
                这个筛选下没有题目
              </span>
            )}
          </div>

          <ReviewQuestion
            graded={graded}
            position={index}
            total={result.questions.length}
            correctedAnswerIndex={filteredIndexes}
            onNavigate={onNavigate}
          />
          {group && question ? (
            <ReadingClues key={question.id} group={group} question={question}
              answer={graded.correctAnswerValue} chosen={graded.responseValue} />
          ) : null}

          <a href="#review-material" className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-accent lg:hidden">
            查看本题原文 <ArrowDown aria-hidden className="size-4" />
          </a>
          <div className="mt-6 flex flex-wrap gap-2 border-t border-edge pt-5">
            <Link href="/today" className="coach-button inline-flex min-h-10 items-center gap-2 rounded-sm bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover">
              返回今日计划 <ArrowRight className="size-4" aria-hidden />
            </Link>
            {result.summary.incorrect > 0 ? (
              <Link
                href="/review"
                className="inline-flex h-10 items-center rounded-sm border border-edge-strong bg-surface-raised px-4 text-sm font-medium text-content transition-colors hover:bg-surface"
              >
                查看复习队列
              </Link>
            ) : null}
            <Link href={`/practice/papers/${paperId}`} className="inline-flex min-h-10 items-center rounded-sm border border-edge-strong px-4 text-sm hover:bg-surface">
              返回试卷
            </Link>
            {/*
              "再练一次"必须真的开启新会话（服务层：已完成会话永不复用），
              因此点下去会直接进入新的作答界面，而不是回到某个浏览页。
            */}
            <form action={startReadingRunAction}>
            <StudySessionField />
              <input type="hidden" name="paperId" value={paperId} />
              <input type="hidden" name="sectionId" value={sectionId} />
              <Button type="submit" variant="ghost" icon={<RotateCcw className="size-3.5" />}>
                再练一次
              </Button>
            </form>
          </div>

          <p className="mt-4 flex items-start gap-1.5 text-[12px] leading-relaxed text-content-faint">
            <Info className="mt-px size-3.5 shrink-0" />
            再练一次会开启新的训练记录并保留这次的。重复练习同一份材料对保持有帮助，
            但要检验「是否真的掌握了」，需要在其他没做过的真题上再看一次。
          </p>
        </div>

        <QuestionNavBar
          mode="review"
          index={index}
          total={result.questions.length}
          onPrev={() => onNavigate(index - 1)}
          onNext={() => onNavigate(index + 1)}
        />
      </section>
    </div>
  );
}

function resultMinutes(result: ReadingTrainingResult) {
  return result.activityMinutes ?? (result.durationSeconds ? studyMinutes(result.durationSeconds) : null);
}

function ReviewSummary({ result }: { result: ReadingTrainingResult }) {
  const duration = resultMinutes(result);
  const { summary } = result;
  const allCorrect = summary.correct === summary.total && summary.total > 0;

  return (
    <div
      className={cn(
        "rounded-lg border px-5 py-4",
        allCorrect ? "border-succ/30 bg-succ/10" : "border-accent/15 bg-accent-soft",
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <p className={cn("text-[15px] font-semibold", allCorrect ? "text-succ" : "text-content")}>
          {allCorrect ? "全部正确" : "本次结果已记录"}
        </p>
        <p className="tabular text-2xl font-semibold text-content">
          {summary.correct}
          <span className="text-base text-content-faint">/{summary.total}</span>
        </p>
      </div>

      {summary.total > 0 ? (
        <div className="mt-3 flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {summary.correct ? <span className="bg-succ" style={{ flex: summary.correct }} /> : null}
          {summary.incorrect ? <span className="bg-danger" style={{ flex: summary.incorrect }} /> : null}
          {summary.skipped ? <span className="bg-content-faint/30" style={{ flex: summary.skipped }} /> : null}
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
        <span className="inline-flex items-center gap-1.5 text-succ">
          <CheckCircle2 className="size-3.5" />
          正确 {summary.correct}
        </span>
        <span className="inline-flex items-center gap-1.5 text-danger">
          <XCircle className="size-3.5" />
          错误 {summary.incorrect}
        </span>
        <span className="inline-flex items-center gap-1.5 text-content-faint">
          <MinusCircle className="size-3.5" />
          未作答 {summary.skipped}
        </span>
        {duration ? (
          <span className="inline-flex items-center gap-1.5 text-content-faint">
            <Clock className="size-3.5" />
            用时 {minutesLabel(duration)}
          </span>
        ) : null}
      </div>

      <div className="mt-2.5 border-t border-edge pt-2.5">
        <p className="text-[12px] font-medium text-content-soft">这份结果怎么读</p>
        <p className="mt-1 text-[12px] leading-relaxed text-content-soft">
          它记录的是「这一次你答得怎么样」，还不足以判断某个能力上的原因 ——
          那种结论需要跨多次、跨材料的证据。
        </p>
      </div>
    </div>
  );
}

function ReviewQuestion({
  graded,
  position,
  total,
  correctedAnswerIndex,
  onNavigate,
}: {
  graded: ReadingTrainingResult["questions"][number];
  position: number;
  total: number;
  correctedAnswerIndex: number[];
  onNavigate: (next: number) => void;
}) {
  const isCorrect = graded.outcome === "correct";
  const isSkipped = graded.outcome === "skipped";
  const positionInFiltered = correctedAnswerIndex.indexOf(position);

  return (
    <article id="review-question" tabIndex={-1} className={cn(styles.sheet, "mt-4 scroll-mt-16 [overflow-wrap:anywhere]")}>
      <div className="flex items-center gap-2 border-b border-edge px-4 py-2.5">
        {isCorrect ? (
          <CheckCircle2 className="size-4 shrink-0 text-succ" />
        ) : isSkipped ? (
          <MinusCircle className="size-4 shrink-0 text-content-faint" />
        ) : (
          <XCircle className="size-4 shrink-0 text-danger" />
        )}
        <span className="tabular text-[12px] font-medium text-content-soft">
          {graded.questionNumber !== null ? `第 ${graded.questionNumber} 题` : `第 ${position + 1} 题`}
        </span>
        <span
          className={cn(
            "rounded-sm px-1.5 py-0.5 text-[11px] font-medium",
            isCorrect
              ? "bg-succ/10 text-succ"
              : isSkipped
                ? "bg-surface-sunken text-content-faint"
                : "bg-danger-soft text-danger",
          )}
        >
          {isCorrect ? "正确" : isSkipped ? "未作答" : "不正确"}
        </span>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            disabled={positionInFiltered <= 0}
            onClick={() => onNavigate(correctedAnswerIndex[positionInFiltered - 1])}
            aria-label="上一个筛选结果"
            className="grid size-11 place-items-center rounded-sm border border-edge-strong text-content-soft transition-colors hover:text-content disabled:opacity-40"
          >
            <ChevronLeft className="size-3.5" />
          </button>
          <button
            type="button"
            disabled={
              positionInFiltered < 0 || positionInFiltered >= correctedAnswerIndex.length - 1
            }
            onClick={() => onNavigate(correctedAnswerIndex[positionInFiltered + 1])}
            aria-label="下一个筛选结果"
            className="grid size-11 place-items-center rounded-sm border border-edge-strong text-content-soft transition-colors hover:text-content disabled:opacity-40"
          >
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      </div>

      <div key={graded.questionId} className={cn(styles.enter, "px-4 py-4")}>
        <p className="text-[15px] leading-relaxed text-content">{graded.prompt}</p>

        {graded.options.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1.5">
            {graded.options.map((option) => {
              const isCorrectOption = graded.correctAnswerLabel.startsWith(`${option.id} —`);
              const isChosen = graded.responseValue === option.id;
              return (
                <li
                  key={option.id}
                  className={cn(
                    "flex items-start gap-2.5 rounded-sm border px-3 py-2.5 text-sm leading-relaxed",
                    isCorrectOption
                      ? "border-succ/35 bg-succ/5 text-content"
                      : isChosen
                        ? "border-danger/35 bg-danger-soft text-content"
                        : "border-edge text-content-soft",
                  )}
                >
                  <span className="mt-0.5 shrink-0 font-mono text-[11px] font-semibold">
                    {option.id.toUpperCase()}
                  </span>
                  <span className="min-w-0">{option.label}</span>
                  {isCorrectOption ? (
                    <span className="ml-auto shrink-0 text-xs font-medium text-succ">正确答案</span>
                  ) : null}
                  {isChosen && !isCorrectOption ? (
                    <span className="ml-auto shrink-0 text-xs font-medium text-danger">你的选择</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[13px]">
            <div className="flex gap-2">
              <dt className="text-content-faint">你的作答</dt>
              <dd className="text-content">{graded.responseValue ?? "（未作答）"}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-content-faint">正确答案</dt>
              <dd className="font-medium text-accent">{graded.correctAnswerLabel}</dd>
            </div>
          </dl>
        )}

        <p className="mt-3 border-t border-edge pt-3 text-sm leading-relaxed text-content-soft">
          {graded.feedback}
        </p>

        {/* 题号跳转：让"把所有错题过一遍"这件事不用靠翻页完成 */}
        <p className="mt-3 text-[12px] text-content-faint">
          共 {total} 题 · 当前位置 {position + 1}
        </p>
      </div>
    </article>
  );
}
