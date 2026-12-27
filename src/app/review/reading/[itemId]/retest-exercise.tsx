"use client";

import { ProgressFill } from "@/components/ui/progress-fill";
import { sessionArgs } from "@/lib/study-session";
import styles from "@/app/practice/exercise.module.css";

import { TimerControl, useStudyTimer } from "@/components/study-timer";
import { ReadingClues } from "@/components/reading-clues";
import { readingMethods } from "@/domain/coach";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode, type FormEvent } from "react";
import { ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { StimulusPane } from "@/app/practice/papers/[paperId]/train/[sectionId]/stimulus-pane";
import { Button } from "@/components/ui/button";
import { AnswerBank, AnswerChoice, AnswerTile } from "@/components/exercise/answer-choice";
import { ExerciseBar, QuestionHeading, QuestionSheet } from "@/components/exercise/workspace";
import { ReadingDesk } from "@/components/exercise/reading-desk";
import { useDraftGuard } from "@/components/ui/use-draft-guard";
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
  label,
  back,
  source,
}: {
  label: string;
  back: { href: string; label: string };
  source: ReactNode;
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
  const timer = useStudyTimer("retest:" + itemId, "reading", !result);
  const [pending, startTransition] = useTransition();
  useDraftGuard(Boolean(choiceId && !result));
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
        const response = await submitReadingRetestAction({ itemId, attemptKey, choiceId, taskId }, ...sessionArgs());
        if (response.ok) {
          setResult(response);
          await timer.clear();
        }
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
    <div className="exercise-view">
      <ExerciseBar title={taskId ? "今日阅读复做" : "阅读错题复做"} back={{ ...back, onLeave: () => { void timer.pause(); } }}
        status={progress && !result && <div className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
          <ProgressFill value={progress.answered} total={progress.total} />
        </div>}>
        {!result && <><span className="hidden sm:inline">预计 2–4 分钟</span><TimerControl timer={timer} /></>}
      </ExerciseBar>
      <ReadingDesk result={!!result} material={<StimulusPane session={{ groups: [group] }} activeQuestion={question} />}>
        <QuestionSheet>
          <QuestionHeading>
            <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 py-1">
              <h2 id="retest-question">{label}</h2>
              <div className="flex items-center gap-1.5">{source}</div>
            </div>
          </QuestionHeading>
          {progress && !result && <p className="tabular mb-3 text-[13px] text-content-soft">今日已做 {progress.answered}/{progress.total} 题</p>}
          <p id="retest-prompt" lang={question.kind === "banked_cloze_blank" ? "zh-CN" : "en"} className="question-stem">{questionText}</p>

          {result ? (
            <div className={cn(styles.enter, "mt-5")}>
              <h3 tabIndex={-1} ref={resultHeading} className={cn("flex scroll-mt-24 items-center gap-2 rounded-md px-4 py-3 text-base font-semibold",
                result.correct ? "bg-succ/10 text-succ" : "bg-warn-soft text-warn")}>
                {result.correct ? <CheckCircle2 aria-hidden className="size-5" /> : <XCircle aria-hidden className="size-5" />}
                {result.correct ? "这次答对了" : "这次答错了"}
              </h3>
              {!result.correct && <p className="mt-3 text-sm leading-relaxed text-content-soft">
                你选了 {question.kind === "mcq" && choiceId.toUpperCase() + " · "}{choices.find(choice => choice.id === choiceId)?.label}
              </p>}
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
            <form className="mt-5" onSubmit={submit}>
              <fieldset aria-describedby="retest-prompt" disabled={pending} className="min-w-0">
                <legend className="sr-only">选择一个答案</legend>
                <RetestChoices kind={question.kind}>
                  {choices.map(choice => {
                    const radio = { name: "choice", value: choice.id, selected: choiceId === choice.id, required: true };
                    const choose = () => setChoiceId(choice.id);
                    return question.kind === "mcq" ? (
                      <AnswerChoice key={choice.id} radio={radio} letter={choice.id.toUpperCase()} text={choice.label} lang="en"
                        onChoose={choose} disabled={pending} />
                    ) : (
                      <AnswerTile key={choice.id} radio={radio} text={choice.id} paragraph={question.kind === "matching_statement"}
                        onChoose={choose} disabled={pending} />
                    );
                  })}
                </RetestChoices>
              </fieldset>
              {choices.length ? (
                <div className="sticky bottom-0 mt-3 bg-surface-raised pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
                  {error && <Notice tone="danger" className="mb-2">{error}</Notice>}
                  <Button type="submit" size="lg" block loading={pending} loadingText="正在提交…" disabled={!choiceId}>提交复做</Button>
                </div>
              ) : (
                <Notice tone="warn">这道题的选项暂时无法读取，请返回查看其他题目。</Notice>
              )}
            </form>
          )}
        </QuestionSheet>
      </ReadingDesk>
    </div>
  );
}

function RetestChoices({ kind, children }: { kind: TrainingQuestionView["kind"]; children: ReactNode }) {
  return kind === "mcq" ? <div className="space-y-2.5">{children}</div>
    : <AnswerBank paragraphs={kind === "matching_statement"}>{children}</AnswerBank>;
}
