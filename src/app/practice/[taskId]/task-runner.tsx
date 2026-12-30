"use client";

import { DraftIndicator, SubmittedDraft, useAnswerDraft, useTaskStart } from "@/components/exercise/answer-draft";
import type { DraftIdentity } from "@/lib/answer-draft";
import { decodeTaskDraft, type TaskDraft } from "./task-draft";
import { ExerciseBar } from "@/components/exercise/workspace";
import { VocabularyReview } from "./vocabulary-review";
import { ReviewExercise, type DueItem } from "./review-exercise";
import { VocabularyExercise } from "./vocabulary-exercise";
import { ProgressFill } from "@/components/ui/progress-fill";
import { sessionArgs } from "@/lib/study-session";
import styles from "@/app/practice/exercise.module.css";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { TimerControl, useStudyTimer } from "@/components/study-timer";
import { studyMinutes } from "@/domain/study-clock";
import Link from "@/components/ui/study-link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Clock, Download, ListChecks, RotateCcw } from "lucide-react";
import { taskLabel } from "@/components/task-label";
import { SavedMark } from "@/components/ui/saved-mark";
import { Button } from "@/components/ui/button";
import { useDraftGuard } from "@/components/ui/use-draft-guard";
import { Textarea } from "@/components/ui/field";
import { Notice, PendingState } from "@/components/ui/states";
import { startExerciseAction, submitTaskAction } from "@/app/actions";
import { SKILL_LABELS, type Skill, type TaskPriority } from "@/domain/types";
import { countEnglishWords, describeWordCount, type TextSelfCheck } from "@/domain/text-self-check";
import type { VocabularyRecap } from "@/services/vocabulary-recap";
import type { SubmissionFeedback } from "@/services/practice";
import { cn, minutesLabel } from "@/lib/client-utils";
import type { ContentView } from "./content-view";

/**
 * 任务执行器。
 *
 * 这是产品闭环的落地点：开始 → 作答 → 提交 → 反馈 → 落库 → Today 更新。
 * 状态机刻意显式化，确保每个状态都有可见反馈：
 *   idle → answering → submitting → done | error
 */

type Phase = "answering" | "submitting" | "done" | "error";

function widthClassFor(kind: string): string {
  if (kind === "writing_drill" || kind === "translation_drill") return "mx-auto max-w-6xl";
  return kind === "review" ? "mx-auto max-w-3xl" : "mx-auto max-w-2xl";
}

interface TaskProp {
  id: string;
  title: string;
  kind: string;
  skill: Skill;
  priority: TaskPriority;
  rationale: string;
  estimatedMinutes: number;
  status: string;
}

export function TaskRunner({
  task,
  content,
  unavailableReason,
  dueItems,
  recap,
  identity,
}: {
  identity?: DraftIdentity;
  task: TaskProp;
  content: ContentView;
  unavailableReason: string | null;
  dueItems: DueItem[];
  recap?: VocabularyRecap | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [phase, setPhase] = useState<Phase>(recap?.feedback ? "done" : "answering");
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<SubmissionFeedback | null>(recap?.feedback ?? null);
  const draft = useAnswerDraft<TaskDraft>(task.status === "completed" || recap?.feedback ? undefined : identity, {
    choices: recap?.choices ?? {}, text: "", index: 0, flags: {}, reviewed: [], revealed: [], recallDrafts: {},
  }, raw => decodeTaskDraft(raw, content, dueItems));
  const { choices, text, flags, index, revealed, recallDrafts } = draft.value;
  const reviewed = useMemo(() => new Set(draft.value.reviewed), [draft.value.reviewed]);

  const feedbackRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (phase === "error") errorRef.current?.scrollIntoView?.({ block: "center" });
  }, [phase]);
  useEffect(() => {
    if (phase !== "done") return;
    feedbackRef.current?.focus({ preventScroll: true });
    feedbackRef.current?.scrollIntoView?.({ block: "start" });
  }, [phase]);

  const alreadyDone = task.status === "completed";
  const blocked = unavailableReason !== null || content.kind === "listening_pending" || content.kind === "unsupported";
  const width = alreadyDone || phase === "done" || blocked ? "mx-auto max-w-3xl" : widthClassFor(task.kind);
  const timer = useStudyTimer(task.id, "exercise", !blocked && !alreadyDone && phase !== "done");

  const { markStarted, warning } = useTaskStart(!!identity && !blocked && task.status === "pending",
    () => startExerciseAction(task.id, ...sessionArgs()), () => void timer.clear());
  function edit(patch: Partial<TaskDraft>) {
    draft.patch(patch);
    markStarted();
  }
  const setText = (text: string) => edit({ text });

  const answeredCount = useMemo(() => {
    if (content.kind === "vocabulary") {
      return content.entries.filter(entry => choices[entry.id]).length;
    }
    if (content.kind === "review") return reviewed.size;
    return text.trim().length > 0 ? 1 : 0;
  }, [choices, reviewed, text, content]);

  const requiredCount = useMemo(() => {
    if (content.kind === "vocabulary") return content.entries.length;
    if (content.kind === "review") return dueItems.length;
    return 1;
  }, [content, dueItems.length]);

  const hasDraft = answeredCount > 0 || Object.values(recallDrafts).some(word => word.trim());
  const canLeave = useDraftGuard(!alreadyDone && phase !== "done" && hasDraft && !draft.saved);
  const canSubmit = !!timer.minutes && !blocked && answeredCount > 0 && phase === "answering";

  function handleSubmit() {
    if (!canSubmit) return;
    setError(null);
    setPhase("submitting");

    const elapsed = studyMinutes(timer.elapsed());

    startTransition(async () => {
      let result;
      try {
        result = await submitTaskAction({
          taskId: task.id,
          answers: Object.entries(choices).map(([questionId, choiceId]) => ({ questionId, choiceId })),
          writing: text,
          reviewedItemIds: [...reviewed],
          recallWords: content.kind === "review" ? dueItems
            .filter(item => item.check && reviewed.has(item.id))
            .map(({ id, dueOn }) => ({ id, dueOn, word: recallDrafts[id] ?? "" })) : undefined,
          elapsedMinutes: elapsed,
        }, ...sessionArgs());
      } catch {
        setError("暂时无法确认是否保存成功。请保留作答，检查连接后再试。");
        setPhase("error");
        return;
      }

      if (!result.ok) {
        setError(result.error);
        setPhase("error");
        return;
      }
      draft.finish();
      await timer.clear();
      setFeedback(result.data);
      setPhase("done");
      // Today 状态需要真实反映这次完成，因此拉取最新服务端数据
      router.refresh();
    });
  }

  if (alreadyDone && phase !== "done") {
    return (
      <div className={width}>
        {identity && <SubmittedDraft slot={identity.slot} />}
        <TaskHeader task={task} />
        <Notice tone="success" className="mt-5" title="这个任务已经完成了">
          {recap ? <>{recap.summary}<p className="mt-2">这份记录只能核对当时的摘要。</p></> :
            "这项练习已保存，可在「进度」中查看。"}
        </Notice>
        <div className="mt-5 flex gap-2">
          <Link className="coach-button inline-flex min-h-11 items-center gap-2 rounded-sm bg-accent px-4 text-sm text-white hover:bg-accent-hover" href="/today">
            返回今日计划 <ArrowRight className="size-4" aria-hidden />
          </Link>
          <Link className="inline-flex min-h-11 items-center rounded-sm border border-edge-strong px-4 text-sm hover:bg-surface" href="/progress">
            查看进度
          </Link>
        </div>
      </div>
    );
  }

  if (phase === "done" && feedback) {
    const title = content.kind === "vocabulary" ? "词汇复盘" : content.kind === "writing" ? "写作自查" :
      content.kind === "translation" ? "翻译自查" : "复习记录";
    return (
      <div className="exercise-view">
        {identity && <SubmittedDraft slot={identity.slot} />}
        <ExerciseBar title={title} back={{ href: "/today", label: "返回今日计划" }}>
          <span className="inline-flex items-center gap-1.5"><SavedMark className="size-4 text-accent" />{feedback.selfCheck ? "摘要已保存" : "进度已保存"}</span>
        </ExerciseBar>
        <div ref={feedbackRef} tabIndex={-1} role="region" aria-label="训练结果"
          className={cn(styles.enter, width, "scroll-mt-24 px-3 py-4 outline-none sm:px-6 sm:py-7")}>
          <FeedbackView feedback={feedback} response={text}
            answers={content.kind === "vocabulary" ? content.entries.map((entry, index) => ({
              id: entry.id, number: index + 1, chosen: entry.choices.find(choice => choice.id === choices[entry.id])?.label,
            })) : []} onBack={() => router.push("/today")} />
        </div>
      </div>
    );
  }

  if (blocked || (content.kind === "vocabulary" && !content.entries.length)) {
    return (
      <div className={width}>
        <TaskHeader task={task} />
        {content.kind === "listening_pending" ? (
          <PendingState className="mt-5" title={`${content.title} · 线下练习`} reason={content.reason} required={content.required} />
        ) : (
          <Notice tone="warn" className="mt-5" title="这个任务当前无法执行">
            {unavailableReason ?? (content.kind === "unsupported" ? content.reason : "内容不可用。")}
          </Notice>
        )}
        <Link className="mt-4 inline-flex min-h-11 items-center text-sm text-accent" href="/today">返回今日计划</Link>
      </div>
    );
  }

  const failure = error && (
    <div ref={errorRef}>
      <Notice tone="danger" className="mt-4" title="提交失败">
        {error}
        <span className="mt-1 block text-sm">作答仍在本页，可以返回修改后重试。</span>
        <Button variant="secondary" className="mt-3 min-h-11" icon={<RotateCcw className="size-4" />}
          onClick={() => { setError(null); setPhase("answering"); }}>返回修改</Button>
      </Notice>
    </div>
  );
  const shortTitle = content.kind === "vocabulary" ? "词汇巩固" : taskLabel(task.title, task.estimatedMinutes);
  const why = (
    <details className="text-sm leading-relaxed text-content-soft">
      <summary className="min-h-11 w-fit">为什么安排这项练习</summary>
      <p className="max-w-2xl pb-1">{task.rationale}</p>
    </details>
  );

  return (
    <div className="exercise-view">
      <ExerciseBar title={shortTitle}
        progress={content.kind === "vocabulary" ? { value: answeredCount, total: requiredCount, compact: true } : undefined}
        back={{ href: "/today", label: "返回今日计划", onLeave: () => { void timer.pause(); } }}>
        <DraftIndicator status={draft.status} />
        <span className="hidden whitespace-nowrap min-[800px]:inline">目标 {task.estimatedMinutes} 分钟</span>
        <TimerControl timer={timer} />
      </ExerciseBar>
      {!timer.minutes && timer.other && <p role="status" className="bg-warn-soft p-3 text-center text-sm text-warn">
        {timer.other.mode === "mock" ? "请先结束模考，再开始本项。" : "另一项还在计时，请先切换到本项计时。"}
      </p>}
      {warning}
      {timer.temporary && <p role="status" className="px-3 pt-2 text-center text-sm text-warn">计时只在当前页面有效</p>}
      {content.kind === "vocabulary" ? (
        <VocabularyExercise content={content} choices={choices} index={index} flags={flags}
          onMove={index => draft.patch({ index })}
          onFlag={id => edit({ flags: { ...flags, [id]: !flags[id] } })}
          onChoose={(id, value) => edit({ choices: { ...choices, [id]: value } })}
          canSubmit={canSubmit} submit={handleSubmit} disabled={phase !== "answering"}
          busy={pending && phase === "submitting"} note={<>
            <p className="min-[800px]:hidden">目标 {task.estimatedMinutes} 分钟</p>{why}
          </>}>
          {failure}
        </VocabularyExercise>
      ) : (
        <div className={cn(width, "px-4 pt-4 pb-6 sm:px-6 sm:pt-6")}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-x-2">
            {why}
            <span className="inline-flex min-h-11 items-center text-[13px] text-content-soft min-[800px]:hidden">
              目标 {task.estimatedMinutes} 分钟
            </span>
          </div>
          {content.kind === "translation" ? (
            <TextBody source={content.sourceText} value={text} onChange={setText} disabled={phase !== "answering"} placeholder="写出你的英文译文…" rows={5} />
          ) : null}
          {content.kind === "writing" ? (
            <TextBody
              source={content.prompt}
              value={text}
              onChange={setText}
              disabled={phase !== "answering"}
              placeholder="用英文作答"
              rows={10}
              wordTarget={{ min: content.minWords, max: content.maxWords }}
            />
          ) : null}
          {content.kind === "review" ? (
            <ReviewExercise items={dueItems} reviewed={reviewed} words={recallDrafts}
              index={index} revealed={revealed} onMove={index => draft.patch({ index })}
              onReveal={id => edit({ revealed: [...revealed, id] })}
              onWord={(id, word) => edit({ recallDrafts: { ...recallDrafts, [id]: word } })}
              onToggle={id => {
                const next = new Set(reviewed);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                edit({ reviewed: [...next] });
              }} disabled={phase !== "answering"} />
          ) : null}

          {failure}
          <div className={styles.submitRow}>
            {content.kind === "review" ? (
              <div>
                <p className="tabular text-sm text-content-soft" role="status">
                  已核对 <strong className="text-accent">{answeredCount}</strong> / {requiredCount}
                </p>
                {requiredCount > 1 && <div className={cn(styles.track, "mt-1.5")} aria-hidden>
                  <ProgressFill value={answeredCount} total={requiredCount} />
                </div>}
              </div>
            ) : (
              <p className={styles.wordCount} aria-hidden>
                <strong>{countEnglishWords(text)}</strong> 词
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" className="min-h-11" disabled={phase === "submitting"} onClick={() => {
                if (canLeave()) { void timer.pause(); router.push("/today"); }
              }}>稍后再做</Button>
              <Button
                className="min-h-11"
                onClick={handleSubmit}
                disabled={!canSubmit}
                loading={pending && phase === "submitting"}
                loadingText="保存中…"
                icon={<CheckCircle2 className="size-4" />}
              >
                {content.kind === "review" ? "保存本次复习" : "提交作答"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TaskHeader({ task }: { task: TaskProp }) {
  return (
    <header className="pb-1">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="rounded-sm bg-accent-soft px-2.5 py-1 text-[13px] font-semibold text-accent">
          {task.kind === "vocabulary_recall" ? "词汇" : SKILL_LABELS[task.skill]}
        </span>
        <span className="rounded-sm border border-edge px-2 py-0.5 text-xs text-content-soft">
          {task.priority === "core" ? "核心" : task.priority === "recommended" ? "推荐" : "可选"}
        </span>
        <span className="ml-auto flex items-center gap-1.5 text-[13px] text-content-soft">
          <Clock className="size-4" />
          {minutesLabel(task.estimatedMinutes)}
        </span>
      </div>
      <h1 className="text-[24px] leading-tight font-semibold tracking-tight text-content sm:text-[28px]">
        {task.title}
      </h1>
      <details className="mt-1 text-sm leading-relaxed text-content-soft">
        <summary className="min-h-9 w-fit">为什么安排这项练习</summary>
        <p className="max-w-2xl pb-1">{task.rationale}</p>
      </details>
    </header>
  );
}

function TextBody({
  source,
  value,
  onChange,
  disabled,
  placeholder,
  rows,
  wordTarget,
}: {
  source: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
  placeholder: string;
  rows: number;
  wordTarget?: { min: number; max: number };
}) {
  const words = countEnglishWords(value);
  return (
    <div className={cn(styles.sheet, styles.desk)}>
      <section aria-label="练习材料">
        <h2 className="text-sm font-semibold text-accent">
          {wordTarget ? `${wordTarget.min < 150 ? "短篇写作" : "写作"} · 本题 ${wordTarget.min}–${wordTarget.max} 词` : "中文原文"}
        </h2>
        <p id="text-source" lang={wordTarget ? "en" : "zh-CN"} className="prose-reading mt-4 whitespace-pre-line text-content">{source}</p>
        <p className={styles.promptHint}>
          {wordTarget ? "先明确立场，再用具体例子支持观点。完成后对照要点自查。" : "先理清主干，再补充修饰成分。完成后对照参考译文检查遗漏。"}
        </p>
      </section>
      <section aria-label="英文作答">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="response" className="text-sm font-semibold text-content">你的作答</label>
          <DownloadDraft text={value} />
        </div>
        <Textarea
          id="response"
          lang="en"
          aria-describedby="text-source word-count"
          className="mt-1.5 text-base leading-relaxed"
          rows={rows}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
        {wordTarget ? (
          <div className={cn(styles.track, "mt-3")} aria-hidden>
            <ProgressFill value={words} total={wordTarget.min} className={words > wordTarget.max ? "bg-warn" : "bg-accent"} />
          </div>
        ) : null}
        <p id="word-count" className={cn("tabular mt-2 text-[13px]", wordTarget && words > wordTarget.max ? "text-warn" : "text-content-soft")}>
          {wordTarget ? describeWordCount(words, wordTarget.min, wordTarget.max) : `约 ${words} 词`}
        </p>
        <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
          交卷后只保存摘要和用时。需要原稿时，请下载保存。
        </p>
      </section>
    </div>
  );
}

// 由用户点击触发，原文仅在本地创建文本文件，不写入学习记录。
function DownloadDraft({ text }: { text: string }) {
  function save() {
    const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.download = "六级练习原稿.txt";
    link.href = url;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <Button variant="secondary" size="sm" className="min-h-11" disabled={!text.trim()} onClick={save} icon={<Download className="size-4" aria-hidden />}>
      下载原稿
    </Button>
  );
}

function SelfCheck({ check, response }: { check: TextSelfCheck; response: string }) {
  const translation = check.kind === "translation";
  return (
    <section aria-label="对照自查" className={cn(styles.sheet, "min-w-0 space-y-5 p-4 text-[15px] leading-relaxed text-content [overflow-wrap:anywhere] sm:p-6")}>
      <div>
        <h2 className="font-semibold">{translation ? "中文原文" : "题目"}</h2>
        <p className="mt-1 whitespace-pre-line">{check.source}</p>
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-accent">你的作答</h2>
          <DownloadDraft text={response} />
        </div>
        <p className="mt-1 whitespace-pre-wrap break-words" lang="en">{response}</p>
        <p className="mt-2 text-[13px] text-content-soft">原稿仅在当前页面显示。离开前点「下载原稿」保存到电脑。</p>
      </div>
      {translation ? (
        <div>
          <h2 className="font-semibold">参考译文</h2>
          <p className="mt-1" lang="en">{check.reference}</p>
        </div>
      ) : null}
      <div>
        <h2 className="font-semibold">{translation ? "逐项核对原意，允许不同表达" : "自查清单 · 在原稿中找到对应句子"}</h2>
        <p className="mt-1 text-[13px] text-content-soft">逐条核对后勾选，勾选状态仅在本页显示。</p>
        <ul className="mt-2 divide-y divide-edge text-content-soft">
          {check.points.map((point) => (
            <li key={point}>
              <label className="flex min-h-11 cursor-pointer items-start gap-2.5 py-2.5 transition-colors has-checked:text-accent">
                <input type="checkbox" className="mt-1 size-4 shrink-0 accent-accent" />
                <span>{point}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-[13px] text-content-soft">要确认{translation ? "有无误译、漏译" : "是否切题、论证是否充分"}，请把原稿和题目一起交给老师或熟悉六级的批改者复核。</p>
    </section>
  );
}

function FeedbackView({ feedback, response, onBack, answers }: {
  feedback: SubmissionFeedback; response: string; onBack: () => void;
  answers: { id: string; number: number; chosen?: string }[];
}) {
  if (feedback.gradedBy === "self-reported") {
    return (
      <div className="mt-5 space-y-4">
        <Notice tone="success" title="复习已记录">{feedback.summary}本次按自主核对记录，不计分。</Notice>
        <Button onClick={onBack} className="min-h-11" icon={<ArrowRight className="size-4" />}>回到今日计划</Button>
      </div>
    );
  }
  const check = feedback.selfCheck;
  const partial = (feedback.unanswered ?? 0) > 0;
  const showRate = !check && !partial && feedback.totalCount > 0;
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="练习反馈" className="rounded-lg border border-accent/15 bg-accent-soft px-4 py-3.5 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-content-soft">
          <h2 className="inline-flex items-center gap-2 text-base font-semibold text-accent">
            <ListChecks className="size-4" aria-hidden />反馈
          </h2>
          <span>{check ? "自查材料 · 待复核" : "本地规则评分"}</span>
          <span className="ml-auto">用时约 {feedback.durationMinutes} 分钟</span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-[15px] leading-relaxed whitespace-pre-line text-content">{feedback.summary}</p>
          {showRate && <p className="tabular text-2xl font-semibold text-accent">{Math.round(feedback.score * 100)}%</p>}
        </div>
        {feedback.reviewItemsCreated > 0 && <p className="mt-1 text-sm text-content-soft">
          已安排 {feedback.reviewItemsCreated} 道错题复习。先看错题，再点题号核对其他词。
        </p>}
        {feedback.disclaimer && <p className="mt-2 text-[13px] leading-relaxed text-content-soft">{feedback.disclaimer}</p>}
      </section>
      {check && <SelfCheck check={check} response={response} />}
      {feedback.details.length > 0 && <VocabularyReview details={feedback.details} answers={answers} />}

      <div className="flex flex-wrap gap-2 border-t border-edge pt-4">
        <Button onClick={onBack} className="min-h-11" icon={<ArrowRight className="size-4" />}>
          返回今日计划
        </Button>
        <Link className="inline-flex min-h-11 items-center rounded-sm border border-edge-strong px-4 text-sm hover:bg-surface-raised" href="/progress">
          查看进度
        </Link>
      </div>
    </div>
  );
}
