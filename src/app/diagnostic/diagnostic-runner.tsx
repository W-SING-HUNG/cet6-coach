"use client";

import { sessionArgs } from "@/lib/study-session";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRight, Check, ChevronDown, Headphones, LayoutGrid,
  RotateCcw, Send, SkipForward, Timer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { useDraftGuard } from "@/components/ui/use-draft-guard";
import { Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import { startDiagnosticAction, submitDiagnosticAction } from "@/app/actions";
import { DIMENSION_LABELS, type DiagnosticDimension } from "@/domain/types";
import { cn } from "@/lib/utils";
import type { DiagnosticAnswerInput } from "@/types/actions";

interface RunnerItem {
  id: string;
  dimension: DiagnosticDimension;
  type: "mcq" | "short_text" | "pending_media";
  difficulty: number;
  prompt: string;
  passage: string | null;
  choices: { id: string; label: string }[] | null;
  estimatedSeconds: number;
}

type Answer = { choiceId: string | null; text: string; skipped: boolean };

function itemStatus(item: RunnerItem, answer?: Answer) {
  if (item.type === "pending_media") return "缺音频";
  if (answer?.skipped) return "已跳过";
  return answer?.choiceId || answer?.text.trim() ? "已作答" : "未作答";
}

export function DiagnosticRunner({ items }: { items: RunnerItem[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [phase, setPhase] = useState<"idle" | "starting" | "submitting">("idle");
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const revisit = useRef<HTMLButtonElement>(null);

  const current = items[index];
  const answer = answers[current.id] ?? { choiceId: null, text: "", skipped: false };
  const isLast = index === items.length - 1;
  const statuses = items.map((item) => itemStatus(item, answers[item.id]));
  const answered = statuses.filter((status) => status === "已作答").length;
  const available = items.filter((item) => item.type !== "pending_media").length;
  const skipped = statuses.filter((status) => status === "已跳过").length;
  const remaining = available - answered;
  useDraftGuard(Object.values(answers).some(answer => answer.choiceId || answer.text.trim()));
  const busy = phase !== "idle" || pending;

  function update(next: Partial<Answer>) {
    setConfirming(false);
    setError(null);
    setAnswers((prev) => ({ ...prev, [current.id]: { ...answer, ...next } }));
  }

  function go(to: number) {
    setExpanded(false);
    setConfirming(false);
    setError(null);
    setIndex(to);
    // 翻过长阅读后，把读屏焦点和视口一起移回新题的开头。
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      if ((heading.current?.getBoundingClientRect().top ?? 0) < 12) {
        heading.current?.scrollIntoView?.({ block: "start" });
      }
    });
  }

  function handleSubmit() {
    if (busy || answered === 0) return;
    if (remaining && !confirming) {
      setConfirming(true);
      requestAnimationFrame(() => revisit.current?.focus());
      return;
    }
    setError(null);
    setConfirming(false);
    setPhase("starting");

    startTransition(async () => {
      try {
        const started = await startDiagnosticAction(...sessionArgs());
        if (!started.ok) {
          setError(started.error);
          setPhase("idle");
          return;
        }

        setPhase("submitting");
        const payload: DiagnosticAnswerInput[] = items.map((item, i) => {
          // 允许撤销跳过，但未恢复的草稿不随答卷提交。
          const stored = statuses[i] === "已作答" ? answers[item.id] : undefined;
          return {
            itemId: item.id,
            dimension: item.dimension,
            choiceId: stored?.choiceId ?? null,
            text: stored?.text?.trim() ? stored.text : null,
            skipped: !stored,
          };
        });

        const result = await submitDiagnosticAction({ sessionId: started.data.sessionId, answers: payload }, ...sessionArgs());
        if (!result.ok) {
          setError(result.error);
          setPhase("idle");
          return;
        }
        router.push("/diagnostic/result");
      } catch {
        setPhase("idle");
        setError("暂时无法确认提交结果。你的作答还在本页，请保持页面打开，确认程序仍在运行后再试。");
      }
    });
  }

  return (
    <Panel className="sm:px-7 sm:py-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 ref={heading} tabIndex={-1} className="tabular scroll-mt-7 text-base font-semibold text-content focus:outline-none">
          第 {index + 1} / {items.length} 题
        </h2>
        <span className="tabular text-[13px] text-content-soft" role="status">已作答 {answered}/{available}</span>
        <button
          type="button"
          className="ml-auto inline-flex min-h-10 items-center gap-1.5 rounded-sm text-[13px] font-medium text-accent hover:underline"
          disabled={busy}
          aria-controls="diagnostic-questions"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <LayoutGrid aria-hidden className="size-4" />
          答题卡
          <ChevronDown aria-hidden className={cn("size-4 transition-transform", expanded && "rotate-180")} />
        </button>
      </div>

      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-sunken" aria-hidden>
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
          style={{ width: `${answered / Math.max(1, available) * 100}%` }}
        />
      </div>

      <div id="diagnostic-questions" hidden={!expanded} className="mt-4 border-b border-edge pb-4">
        <p className="mb-3 text-[13px] text-content-soft">
          点击题号回看。已跳过 {skipped} 题，未答 {remaining - skipped} 题。缺音频的题不计入进度。
        </p>
        <div className="grid grid-cols-5 gap-2 min-[410px]:grid-cols-6 sm:grid-cols-9">
          {items.map((item, i) => (
            <button
              type="button"
              key={item.id}
              disabled={busy}
              aria-current={i === index ? "step" : undefined}
              aria-label={`第 ${i + 1} 题，${DIMENSION_LABELS[item.dimension]}，${statuses[i]}`}
              className={cn(
                "tabular relative grid min-h-10 place-items-center rounded-sm border text-sm font-medium transition-colors hover:border-accent",
                i === index && "ring-2 ring-accent ring-offset-1",
                statuses[i] === "已作答" ? "border-accent/30 bg-accent-soft text-accent"
                  : statuses[i] === "已跳过" ? "border-warn/40 bg-warn-soft text-warn"
                  : "border-edge-strong text-content-soft",
              )}
              onClick={() => go(i)}
            >
              {i + 1}
              <span aria-hidden className="absolute right-0.5 bottom-0.5">
                {statuses[i] === "已作答" ? <Check className="size-3" />
                  : statuses[i] === "已跳过" ? <SkipForward className="size-3" />
                  : statuses[i] === "缺音频" ? <Headphones className="size-3" /> : null}
              </span>
            </button>
          ))}
        </div>
      </div>

      {current.type === "pending_media" ? (
        <div className="my-6 text-center">
          <Headphones aria-hidden className="mx-auto mb-3 size-12 rounded-full bg-accent-soft p-3 text-accent" />
          <h3 className="font-semibold text-content">{current.prompt}</h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-content-soft">
            这道题不计分，也不算漏答。以后请用自备真题录音做听力，首听作答后在「阶段计划」里登记整卷成绩。
          </p>
        </div>
      ) : (
        <div key={current.id} className="mt-5">
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
            <span className="rounded-sm bg-accent-soft px-2.5 py-1 font-medium text-accent">
              {DIMENSION_LABELS[current.dimension]}
            </span>
            <span className="flex items-center gap-1.5 text-content-soft">
              难度
              <span className="sr-only">{current.difficulty} / 3</span>
              <span aria-hidden className="flex items-end gap-0.5">
                {[1, 2, 3].map((level) => (
                  <span
                    key={level}
                    className={cn("w-1 rounded-full", level <= current.difficulty ? "bg-accent" : "bg-edge-strong")}
                    style={{ height: level * 4 + 2 }}
                  />
                ))}
              </span>
            </span>
            {current.estimatedSeconds > 0 ? (
              <span className="ml-auto inline-flex items-center gap-1.5 text-content-soft">
                <Timer aria-hidden className="size-4" />
                建议 {current.estimatedSeconds % 60 === 0 ? `${current.estimatedSeconds / 60} 分钟` : `${current.estimatedSeconds} 秒`}
              </span>
            ) : null}
          </div>

          {current.passage && current.dimension === "reading" ? (
            <details open className="mb-4 rounded-md bg-surface px-4">
              <summary className="cursor-pointer py-3 text-sm font-medium text-accent">阅读原文</summary>
              <p className="prose-reading pb-4 whitespace-pre-line text-content" lang="en">{current.passage}</p>
            </details>
          ) : null}

          <h3 id="diagnostic-prompt" className="mb-4 text-[17px] leading-relaxed font-medium text-content sm:text-lg">
            {current.prompt}
          </h3>
          {current.passage && current.dimension !== "reading" ? (
            <p className="mb-4 rounded-md bg-surface px-4 py-3 leading-relaxed whitespace-pre-line text-content">
              {current.passage}
            </p>
          ) : null}

          {current.type === "mcq" && current.choices ? (
            <fieldset className="flex flex-col gap-2.5" disabled={busy} aria-describedby="diagnostic-prompt">
              <legend className="sr-only">选择一个答案</legend>
              {current.choices.map((choice) => {
                const selected = !answer.skipped && answer.choiceId === choice.id;
                return (
                  <label
                    key={choice.id}
                    className={cn(
                      "relative flex min-h-13 cursor-pointer items-center gap-3 rounded-md border px-3.5 py-2.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-accent has-focus-visible:ring-offset-2",
                      selected
                        ? "border-accent bg-accent-soft text-content"
                        : "border-edge-strong bg-surface-raised text-content-soft hover:border-accent hover:bg-surface hover:text-content",
                      busy && "cursor-not-allowed opacity-60",
                    )}
                  >
                    <input
                      type="radio"
                      name={`q-${current.id}`}
                      value={choice.id}
                      checked={selected}
                      onChange={() => update({ choiceId: choice.id, skipped: false })}
                      className="sr-only"
                    />
                    <span
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-semibold transition-colors",
                        selected ? "bg-accent text-surface-raised" : "bg-surface-sunken text-content-soft",
                      )}
                    >
                      {choice.id.toUpperCase()}
                    </span>
                    <span lang="en">{choice.label}</span>
                    {selected ? <Check aria-hidden className="ml-auto size-5 shrink-0 text-accent" strokeWidth={2.5} /> : null}
                  </label>
                );
              })}
            </fieldset>
          ) : (
            <>
              <Textarea
                aria-labelledby="diagnostic-prompt"
                rows={current.dimension === "writing" ? 8 : 4}
                value={answer.text}
                disabled={busy}
                className="text-base"
                onChange={(event) => update({ text: event.target.value, skipped: false })}
                placeholder={current.dimension === "writing" ? "用英文作答，提交后可核对原稿。" : "写出你的英文译文。"}
              />
              <p className="tabular mt-1 text-right text-[13px] text-content-soft">
                {answer.text.trim() ? answer.text.trim().split(/\s+/).length : 0} 词
                {current.dimension === "writing" ? " · 目标 60–90 词" : null}
              </p>
            </>
          )}
        </div>
      )}

      {answer.skipped ? (
        <p role="status" className="mt-3 text-sm text-warn">已标记跳过。恢复作答或修改答案后，这题才会提交。</p>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-4">
        <Button variant="secondary" className="px-2.5 sm:px-4" onClick={() => go(index - 1)} disabled={index === 0 || busy}>
          <ArrowLeft aria-hidden className="hidden size-4 sm:block" /> 上一题
        </Button>
        {current.type !== "pending_media" ? (
          <Button
            variant="ghost"
            className="px-1 sm:px-3"
            disabled={busy}
            onClick={() => {
              update({ skipped: !answer.skipped });
              if (!answer.skipped && !isLast) go(index + 1);
            }}
          >
            {answer.skipped ? <RotateCcw aria-hidden className="hidden size-4 sm:block" />
              : <SkipForward aria-hidden className="hidden size-4 sm:block" />}
            {answer.skipped ? "恢复作答" : "跳过这题"}
          </Button>
        ) : null}
        {!isLast ? (
          <Button onClick={() => go(index + 1)} className="px-2.5 sm:px-4" disabled={busy}>
            下一题 <ArrowRight aria-hidden className="hidden size-4 sm:block" />
          </Button>
        ) : (
          <Button onClick={handleSubmit} disabled={!answered || busy || confirming}
            loading={busy} loadingText={phase === "starting" ? "准备提交…" : "整理作答…"}>
            提交诊断 <Send aria-hidden className="size-4" />
          </Button>
        )}
      </div>

      {error ? <Notice tone="danger" className="mt-4" title="提交失败">{error}</Notice> : null}
      {confirming ? (
        <div className="mt-4 rounded-md bg-warn-soft p-4">
          <p className="text-sm leading-relaxed text-warn" role="alert">
            还有 {remaining} 题未作答，其中 {skipped} 题已跳过。现在提交后将无法补答，未答题不会计错。
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button ref={revisit} onClick={() => go(statuses.findIndex((status) => status === "未作答" || status === "已跳过"))}>
              返回补答
            </Button>
            <Button variant="secondary" onClick={handleSubmit}>仍然提交</Button>
          </div>
        </div>
      ) : !isLast ? (
        <div className="mt-2 text-right">
          <Button variant="ghost" disabled={!answered || busy} onClick={handleSubmit} size="sm"
            loading={busy} loadingText="整理作答…">
            提前提交诊断
          </Button>
        </div>
      ) : !answered ? <p className="mt-4 text-sm text-content-soft">至少作答一题才能提交。</p> : null}
    </Panel>
  );
}
