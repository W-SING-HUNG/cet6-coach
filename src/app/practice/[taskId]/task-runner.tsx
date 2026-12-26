"use client";

import { ProgressFill } from "@/components/ui/progress-fill";
import { sessionArgs } from "@/lib/study-session";
import styles from "@/app/practice/exercise.module.css";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { TimerControl, useStudyTimer } from "@/components/study-timer";
import { studyMinutes } from "@/domain/study-clock";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, CheckCircle2, Clock, Download, ListChecks, RotateCcw, XCircle } from "lucide-react";
import { SavedMark } from "@/components/ui/saved-mark";
import { Button } from "@/components/ui/button";
import { useDraftGuard } from "@/components/ui/use-draft-guard";
import { Textarea } from "@/components/ui/field";
import { Notice, PendingState } from "@/components/ui/states";
import { submitTaskAction } from "@/app/actions";
import { SKILL_LABELS, type Skill, type TaskPriority } from "@/domain/types";
import { countEnglishWords, describeWordCount, type TextSelfCheck } from "@/domain/text-self-check";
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

interface DueItem {
  id: string;
  prompt: string;
  skill: Skill;
  dueOn: string;
}

export function TaskRunner({
  task,
  content,
  unavailableReason,
  dueItems,
}: {
  task: TaskProp;
  content: ContentView;
  unavailableReason: string | null;
  dueItems: DueItem[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [phase, setPhase] = useState<Phase>("answering");
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<SubmissionFeedback | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [text, setText] = useState("");
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());

  const feedbackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (phase !== "done") return;
    feedbackRef.current?.focus({ preventScroll: true });
    feedbackRef.current?.scrollIntoView?.({ block: "start" });
  }, [phase]);

  const alreadyDone = task.status === "completed";
  const blocked = unavailableReason !== null || content.kind === "listening_pending" || content.kind === "unsupported";
  const width = alreadyDone || phase === "done" || blocked ? "mx-auto max-w-3xl" : widthClassFor(task.kind);
  const timer = useStudyTimer(task.id, "exercise", !blocked && !alreadyDone && phase !== "done");

  const answeredCount = useMemo(() => {
    if (content.kind === "vocabulary") {
      return Object.keys(choices).length;
    }
    if (content.kind === "review") return reviewed.size;
    return text.trim().length > 0 ? 1 : 0;
  }, [choices, reviewed, text, content.kind]);

  const requiredCount = useMemo(() => {
    if (content.kind === "vocabulary") return content.entries.length;
    if (content.kind === "review") return dueItems.length;
    return 1;
  }, [content, dueItems.length]);

  const canLeave = useDraftGuard(!alreadyDone && phase !== "done" && answeredCount > 0);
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
        <TaskHeader task={task} />
        <Notice tone="success" className="mt-5" title="这个任务已经完成了">
          这项练习已保存，可在「进度」中查看。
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
    return (
      <div className={width}>
        <TaskHeader task={task} />
        <div ref={feedbackRef} tabIndex={-1} role="region" aria-label="训练结果" className={cn(styles.enter, "scroll-mt-24 outline-none")}>
          <FeedbackView feedback={feedback} response={text} onBack={() => router.push("/today")} />
        </div>
      </div>
    );
  }

  return (
    <div className={width}>
      <TaskHeader task={task} />
      {!blocked && <div className="study-clock compact-clock sticky top-0 z-20 mt-4 flex flex-wrap items-center justify-between gap-x-2 border-y border-edge bg-surface-raised px-3 py-1">
        <span className="text-sm text-content-soft">{timer.running ? "已用时间" : timer.minutes ? "已暂停" : "未计时"} · 目标 {task.estimatedMinutes} 分钟</span>
        <TimerControl timer={timer} />
        {!timer.minutes && timer.other && <p className="w-full pb-2 text-sm text-warn">
          {timer.other.mode === "mock" ? "请先结束模考，再开始本项。" : "另一项还在计时，请先切换到本项计时。"}
        </p>}
        {timer.temporary && <span className="text-xs text-warn">计时只在当前页面有效</span>}
      </div>}

      {blocked ? (
        content.kind === "listening_pending" ? (
          <PendingState
            className="mt-5"
            title={`${content.title}：音频素材待补`}
            reason={content.reason}
            required={content.required}
          />
        ) : (
          <Notice tone="warn" className="mt-5" title="这个任务当前无法执行">
            {unavailableReason ?? (content.kind === "unsupported" ? content.reason : "内容不可用。")}
          </Notice>
        )
      ) : (
        <div className="mt-5">
          {content.kind === "vocabulary" ? (
            <VocabularyBody content={content} choices={choices} onChoose={(q, c) => setChoices((p) => ({ ...p, [q]: c }))} disabled={phase !== "answering"} />
          ) : null}
          {content.kind === "translation" ? (
            <TextBody source={content.sourceText} value={text} onChange={setText} disabled={phase !== "answering"} placeholder="写出你的英文译文…" rows={5} label="中文原文" />
          ) : null}
          {content.kind === "writing" ? (
            <TextBody
              source={content.prompt}
              value={text}
              onChange={setText}
              disabled={phase !== "answering"}
              placeholder="用英文作答"
              rows={10}
              label={content.minWords < 150 ? "短篇练习 · 考场整篇为 150–200 词" : "题目"}
              wordTarget={{ min: content.minWords, max: content.maxWords }}
            />
          ) : null}
          {content.kind === "review" ? (
            <ReviewBody items={dueItems} reviewed={reviewed} onToggle={(id) =>
              setReviewed((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            } disabled={phase !== "answering"} />
          ) : null}

          {error ? (
            <Notice tone="danger" className="mt-4" title="提交失败">
              {error}
              <span className="mt-1 block text-[12px]">你的作答还在这页上，修好问题后可以直接重试。</span>
            </Notice>
          ) : null}

          {content.kind === "vocabulary" && answeredCount > 0 && answeredCount < requiredCount ? (
            <p className="mt-4 text-[13px] leading-relaxed text-content-soft">
              提交后本次练习结束。未答的 {requiredCount - answeredCount} 题不计分，也不进入错题复习。
            </p>
          ) : null}
          <div className="sticky bottom-0 z-10 mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-edge bg-surface py-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <p className="tabular text-sm text-content-soft" role="status">
                  {content.kind === "review" ? "已勾选" : "已作答"} <strong className="text-accent">{answeredCount}</strong> / {requiredCount}
                </p>
                {requiredCount > 1 ? (
                  <div className={cn(styles.track, "mt-1.5")} aria-hidden>
                    <ProgressFill value={answeredCount} total={requiredCount} />
                  </div>
                ) : null}
              </div>
              {content.kind === "vocabulary" && answeredCount < requiredCount ? (
                <Button variant="ghost" size="sm" disabled={phase !== "answering"} onClick={() => {
                  const first = content.entries.findIndex((entry) => !choices[entry.id]);
                  const item = document.getElementById(`vocab-${first}`);
                  item?.querySelector("input")?.focus({ preventScroll: true });
                  item?.scrollIntoView({ block: "center" });
                }}>跳到未答题</Button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={phase === "submitting"} onClick={() => {
                if (canLeave()) { void timer.pause(); router.push("/today"); }
              }}>稍后再做</Button>
              <Button
                onClick={handleSubmit}
                disabled={!canSubmit}
                loading={pending && phase === "submitting"}
                loadingText={content.kind === "vocabulary" ? "核对中…" : "保存中…"}
                icon={<CheckCircle2 className="size-4" />}
              >
                {content.kind === "review" ? "保存本次复习" : "提交作答"}
              </Button>
            </div>
          </div>

          {phase === "error" ? (
            <div className="mt-3">
              <Button variant="secondary" size="sm" icon={<RotateCcw className="size-3.5" />} onClick={() => setPhase("answering")}>
                返回修改
              </Button>
            </div>
          ) : null}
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
          {SKILL_LABELS[task.skill]}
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

function VocabularyBody({
  content,
  choices,
  onChoose,
  disabled,
}: {
  content: Extract<ContentView, { kind: "vocabulary" }>;
  choices: Record<string, string>;
  onChoose: (questionId: string, choiceId: string) => void;
  disabled: boolean;
}) {
  return (
    <ol className="flex flex-col gap-4">
      {content.entries.map((entry, index) => (
        <li key={entry.id} id={`vocab-${index}`} className={cn(styles.sheet, "p-4 sm:p-6")}>
          <div className="mb-2 flex items-center gap-3">
            <span className="tabular text-[13px] font-semibold text-accent">第 {index + 1} 题</span>
            <span className="text-sm text-content-soft">{entry.phonetic}</span>
            {choices[entry.id] ? (
              <span className={cn(styles.enter, "ml-auto flex items-center gap-1 text-xs font-medium text-accent")}>
                <Check className="size-4" aria-hidden /> 已选
              </span>
            ) : null}
          </div>
          <p id={`stem-${index}`} lang="en" className="prose-reading mb-4 text-content">{entry.sentence}</p>
          <fieldset className="grid min-w-0 gap-2 sm:grid-cols-2" disabled={disabled} aria-describedby={`stem-${index}`}>
            <legend className="sr-only">选择正确的词</legend>
            {entry.choices.map((choice) => {
              const selected = choices[entry.id] === choice.id;
              return (
                <label
                  key={choice.id}
                  className={cn(
                    styles.choice,
                    "flex min-h-12 cursor-pointer items-center gap-2.5 rounded-md border px-3.5 py-2 text-[15px]",
                    selected
                      ? "border-accent bg-accent-soft text-content"
                      : "border-edge text-content-soft hover:border-content-faint hover:text-content",
                    disabled && "cursor-not-allowed opacity-70",
                  )}
                >
                  <input
                    type="radio"
                    name={`v-${entry.id}`}
                    checked={selected}
                    onChange={() => onChoose(entry.id, choice.id)}
                    className="sr-only"
                  />
                  <span aria-hidden className={cn(styles.badge, "grid size-5 shrink-0 place-items-center rounded-full border",
                    selected ? "border-accent bg-accent text-white" : "border-edge-strong")}>
                    {selected ? <Check className="size-3.5" strokeWidth={3} /> : null}
                  </span>
                  <span>{choice.label}</span>
                </label>
              );
            })}
          </fieldset>
        </li>
      ))}
    </ol>
  );
}

function TextBody({
  source,
  value,
  onChange,
  disabled,
  placeholder,
  rows,
  label,
  wordTarget,
}: {
  source: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
  placeholder: string;
  rows: number;
  label: string;
  wordTarget?: { min: number; max: number };
}) {
  const words = countEnglishWords(value);
  return (
    <div className={cn(styles.sheet, styles.desk)}>
      <section aria-label="练习材料">
        <h2 className="text-sm font-semibold text-accent">{label}</h2>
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
            <ProgressFill value={words} total={wordTarget.min} />
          </div>
        ) : null}
        <p id="word-count" className={cn("tabular mt-2 text-[13px]", wordTarget && words > wordTarget.max ? "text-warn" : "text-content-soft")}>
          {wordTarget ? describeWordCount(words, wordTarget.min, wordTarget.max) : `约 ${words} 词`}
        </p>
        <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
          只记录练习摘要和用时。离开前请下载原稿。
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
    <Button variant="secondary" size="sm" className="min-h-10" disabled={!text.trim()} onClick={save} icon={<Download className="size-4" aria-hidden />}>
      下载原稿
    </Button>
  );
}

function ReviewBody({
  items,
  reviewed,
  onToggle,
  disabled,
}: {
  items: DueItem[];
  reviewed: Set<string>;
  onToggle: (id: string) => void;
  disabled: boolean;
}) {
  if (items.length === 0) {
    return (
      <Notice tone="info" title="这项复习暂时没有待处理内容">
        返回今日计划，继续下一步。
      </Notice>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] leading-relaxed text-content-soft">
        先试着回忆答案或错因，再核对原练习。复习过一项就勾选一项，剩余项目会留在队列里。
      </p>
      <ul className={cn(styles.sheet, "overflow-hidden")}>
        {items.map((item, index) => {
          const checked = reviewed.has(item.id);
          return (
            <li
              key={item.id}
              className={cn("transition-colors", index !== items.length - 1 && "border-b border-edge", checked ? "bg-accent-soft" : "hover:bg-surface")}
            >
              <label className={cn("flex cursor-pointer items-start gap-3 px-4 py-4", disabled && "cursor-not-allowed opacity-70")}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => onToggle(item.id)}
                  className="mt-0.5 size-5 shrink-0 accent-accent"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm leading-relaxed text-content">{item.prompt}</span>
                  <span className="mt-1 block text-xs text-content-faint">
                    {SKILL_LABELS[item.skill]} · 到期 {item.dueOn}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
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

function FeedbackView({ feedback, response, onBack }: { feedback: SubmissionFeedback; response: string; onBack: () => void }) {
  if (feedback.gradedBy === "self-reported") {
    return (
      <div className="mt-5 space-y-4">
        <Notice tone="success" title="复习已记录">{feedback.summary}</Notice>
        <Button onClick={onBack} icon={<ArrowRight className="size-4" />}>回到今日计划</Button>
      </div>
    );
  }
  const check = feedback.selfCheck;
  const partial = (feedback.unanswered ?? 0) > 0;
  const showRate = !check && !partial && feedback.totalCount > 0;
  return (
    <div className="mt-5 flex flex-col gap-4">
      <div className="rounded-lg border border-accent/15 bg-accent-soft p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <p className="flex items-center gap-2 text-[17px] font-semibold text-content">
            <SavedMark className="size-5 shrink-0 text-accent" />
            {check ? "已经记录，继续加强自查" : partial ? "已记录本次作答"
              : feedback.correctCount === feedback.totalCount ? "完成得不错" : "已经记录，继续加强"}
          </p>
          {showRate ? (
            <p className="tabular text-3xl font-semibold text-accent">
              {Math.round(feedback.score * 100)}%
            </p>
          ) : null}
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
          {check ? "待复核 · " : showRate ? `本次答对 ${feedback.correctCount} / ${feedback.totalCount} · ` : null}
          用时约 {feedback.durationMinutes} 分钟
        </p>
      </div>

      <div className={cn(styles.sheet, "p-5")}>
        <p className="mb-2 flex flex-wrap items-center gap-2 text-[13px] font-medium text-content">
          <ListChecks className="size-4 text-accent" aria-hidden />
          反馈
          <span className="rounded-sm border border-edge-strong px-2 py-0.5 text-xs text-content-faint">
            {check ? "自查材料" : "本地规则评分"}
          </span>
        </p>
        <p className="whitespace-pre-line text-sm leading-relaxed text-content-soft">{feedback.summary}</p>
        {feedback.disclaimer ? (
          <p className="mt-3 rounded-sm border border-edge bg-surface-sunken px-3 py-2 text-[12px] leading-relaxed text-content-faint">
            {feedback.disclaimer}
          </p>
        ) : null}
      </div>

      {check ? <SelfCheck check={check} response={response} /> : null}

      {feedback.details.length > 0 ? (
        <div className={styles.sheet}>
          <p className="border-b border-edge px-4 py-2.5 text-[13px] font-medium text-content">逐题结果</p>
          <ul>
            {feedback.details.map((detail, index) => (
              <li
                key={`${detail.questionId}-${index}`}
                className={cn("px-4 py-3", index !== feedback.details.length - 1 && "border-b border-edge")}
              >
                <div className="flex items-start gap-2.5">
                  {detail.correct ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-succ" />
                  ) : (
                    <XCircle className="mt-0.5 size-4 shrink-0 text-danger" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] leading-relaxed text-content">{detail.prompt}</p>
                    {!detail.correct ? (
                      <p className="mt-1.5 text-[12px] leading-relaxed text-content-soft">
                        <span className="font-medium text-content">正确答案：</span>
                        {detail.correctAnswer}
                      </p>
                    ) : null}
                    {detail.explanation ? (
                      <p className="mt-1 text-[13px] leading-relaxed text-content-soft">{detail.explanation}</p>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {feedback.reviewItemsCreated > 0 ? (
        <Notice tone="info" title="错题复习">
          本次有 {feedback.reviewItemsCreated} 道错题已安排复习。下次先遮住答案，解释为什么选这个词，再核对搭配和句意。
        </Notice>
      ) : null}

      <div className="flex flex-wrap gap-2 border-t border-edge pt-4">
        <Button onClick={onBack} icon={<ArrowRight className="size-4" />}>
          返回今日计划
        </Button>
        <Link className="inline-flex min-h-10 items-center rounded-sm border border-edge-strong px-4 text-sm hover:bg-surface" href="/progress">
          查看进度
        </Link>
      </div>
    </div>
  );
}
