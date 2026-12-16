"use client";

import styles from "@/app/practice/exercise.module.css";

import { ReadingClues } from "@/components/reading-clues";
import { readingMethods } from "@/domain/coach";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { ArrowDown, ArrowRight, ArrowUp, CheckCircle2, XCircle } from "lucide-react";
import { StimulusPane } from "@/app/practice/papers/[paperId]/train/[sectionId]/stimulus-pane";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import { formatDisplayDate } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { TrainingGroupView, TrainingQuestionView } from "@/services/expert-training";
import { submitReadingRetestAction } from "./actions";

type RetestResult = Extract<Awaited<ReturnType<typeof submitReadingRetestAction>>, { ok: true }>;

function choicesFor(question: TrainingQuestionView, group: TrainingGroupView) {
  if (question.kind === "matching_statement") {
    return (group.paragraphs ?? []).map(({ label }) => ({ id: label, label: `段落 ${label}` }));
  }
  if (question.kind === "banked_cloze_blank") {
    return (group.wordBank ?? []).map((word) => ({ id: word, label: word }));
  }
  return question.options;
}

export function RetestExercise({
  itemId,
  attemptKey,
  taskId,
  progress,
  group,
  question,
}: {
  itemId: string;
  attemptKey: string;
  taskId?: string;
  progress?: { answered: number; total: number };
  group: TrainingGroupView;
  question: TrainingQuestionView;
}) {
  const [choiceId, setChoiceId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RetestResult | null>(null);
  const [pending, startTransition] = useTransition();
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const choices = choicesFor(question, group);
  const method = readingMethods[question.kind === "matching_statement" ? "reading.matching" :
    question.kind === "banked_cloze_blank" ? "reading.banked_cloze" : "reading.careful_reading"];
  const questionText = question.stem ?? question.statement ?? `请选择第 ${question.blankId} 空的词。`;

  useEffect(() => {
    if (result) resultHeading.current?.focus();
  }, [result]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || result || !choiceId) return;
    setError(null);

    startTransition(async () => {
      try {
        const response = await submitReadingRetestAction({ itemId, attemptKey, choiceId, taskId });
        if (response.ok) setResult(response);
        else setError(response.error);
      } catch {
        setError("本次复做暂时未能提交。你可以重试，或返回查看是否已保存。");
      }
    });
  }

  const nextItemId = result?.nextItemId;
  const nextHref = taskId
    ? nextItemId ? `/review/reading/${encodeURIComponent(nextItemId)}?taskId=${encodeURIComponent(taskId)}` : "/today"
    : "/review";
  const nextLabel = taskId ? nextItemId ? "做下一题" : "回到今日计划" : "查看复习队列";

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-6">
      <Panel className="min-w-0 lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1 lg:self-start" aria-labelledby="retest-question">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="retest-question" tabIndex={-1} className="scroll-mt-24 text-base font-semibold text-accent">
            {question.number === null ? "本次复做" : `第 ${question.number} 题`}
          </h2>
          {progress && !result ? (
            <div className="tabular text-[13px] text-content-soft">
              今日已做 {progress.answered}/{progress.total} 题
              <div className={cn(styles.track, "mt-1.5")} aria-hidden>
                <span style={{ width: `${100 * progress.answered / Math.max(1, progress.total)}%` }} />
              </div>
            </div>
          ) : null}
        </div>
        <p id="retest-prompt" className="mt-3 text-base leading-relaxed text-content [overflow-wrap:anywhere]">{questionText}</p>

        {result ? (
          <div className={cn(styles.enter, "mt-5")}>
            <h3 tabIndex={-1} ref={resultHeading} className={cn("flex scroll-mt-24 items-center gap-2 rounded-md px-4 py-3 text-base font-semibold",
              result.correct ? "bg-succ/10 text-succ" : "bg-warn-soft text-warn")}>
              {result.correct ? <CheckCircle2 aria-hidden className="size-5" /> : <XCircle aria-hidden className="size-5" />}
              {result.correct ? "这次答对了" : "这次答错了"}
            </h3>
            <p className="mt-2 break-words text-sm text-content">
              <span className="font-medium">正确答案</span> {result.correctAnswer}
            </p>
            <p className="mt-2 break-words text-sm leading-relaxed text-content-soft">
              {result.explanation || "回到原文，找出能支持这个答案的用词或句子。"}
            </p>
            <ReadingClues group={group} question={question} answer={result.correctAnswerValue} chosen={choiceId} />
            <p className="mt-3 text-sm leading-relaxed text-content-soft">
              {result.nextDueOn
                ? `从 ${formatDisplayDate(result.nextDueOn)} 起可以再次复做。到了学习日，系统会按当天时间安排。`
                : "这道题的两次间隔复做均已答对，可以把时间留给其他题。"}
            </p>
            {!result.correct ? (
              <Link href={`/practice/coach/${method.id}`} prefetch={false}
                className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
                可选原创短课 · {method.name}
              </Link>
            ) : null}
            {result.plannedFinished ? (
              <p className="mt-2 text-sm font-medium text-content">今日安排的阅读复做已完成。</p>
            ) : null}
            <Link
              href={nextHref}
              prefetch={false}
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-sm bg-accent px-4 text-sm font-medium text-surface-raised transition-colors hover:bg-accent-hover"
            >
              {nextLabel} <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        ) : (
          <form className="mt-4 space-y-4" onSubmit={submit}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-content-soft">
              <p>先回忆做题思路，再从原文找依据、选答案。预计 2–4 分钟。</p>
              <a href="#retest-material" className="inline-flex min-h-10 items-center gap-1.5 font-medium text-accent hover:underline lg:hidden">
                查看原文 <ArrowDown aria-hidden="true" className="size-3.5" />
              </a>
            </div>

            <fieldset aria-describedby="retest-prompt" disabled={pending} className="min-w-0">
              <legend className="mb-2 text-sm font-medium text-content">选择一个答案</legend>
              <div className={cn("grid gap-2", question.kind !== "mcq" && "grid-cols-2")}>
                {choices.map((choice) => (
                  <label
                    key={choice.id}
                    className={cn(
                      styles.choice,
                      "flex min-h-12 cursor-pointer items-start gap-2.5 rounded-md border px-3 py-3 text-[15px] leading-relaxed text-content",
                      choiceId === choice.id ? "border-accent bg-accent-soft" : "border-edge hover:bg-surface",
                    )}
                  >
                    <input
                      type="radio"
                      name="choice"
                      value={choice.id}
                      checked={choiceId === choice.id}
                      onChange={() => setChoiceId(choice.id)}
                      required
                      className="mt-1 size-4 shrink-0 accent-accent"
                    />
                    {question.kind === "mcq" ? (
                      <span className="shrink-0 font-medium text-content-soft">{choice.id}.</span>
                    ) : null}
                    <span className="min-w-0 break-words">{choice.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {error ? <Notice tone="danger">{error}</Notice> : null}
            {choices.length > 0 ? (
              <Button type="submit" size="lg" block loading={pending} loadingText="正在提交…" disabled={!choiceId}>
                提交复做
              </Button>
            ) : (
              <Notice tone="warn">这道题的选项暂时无法读取，请返回查看其他题目。</Notice>
            )}
          </form>
        )}
      </Panel>

      <Panel className="min-w-0 lg:col-start-1 lg:row-start-1" aria-labelledby="retest-material">
        <div className="sticky top-0 z-10 mb-3 flex items-center justify-between gap-3 bg-surface-raised sm:top-[72px] lg:static">
          <h2 id="retest-material" tabIndex={-1} className="scroll-mt-24 text-base font-semibold text-content">
            原文
          </h2>
          <a href="#retest-question" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-accent hover:underline lg:hidden">
            回到题目 <ArrowUp aria-hidden="true" className="size-3.5" />
          </a>
        </div>
        <StimulusPane session={{ groups: [group] }} activeQuestion={question} />
      </Panel>
    </div>
  );
}
