"use client";

import Link from "next/link";
import { z } from "zod";
import { DraftIndicator, useAnswerDraft } from "@/components/exercise/answer-draft";
import type { DraftIdentity } from "@/lib/answer-draft";
import { AnswerChoice } from "@/components/exercise/answer-choice";
import { FlagButton, QuestionMap, QuestionPicker } from "@/components/exercise/question-map";
import { ExerciseBar, ExerciseLayout, QuestionActions, QuestionHeading, QuestionSheet } from "@/components/exercise/workspace";
import { ReadingDesk } from "@/components/exercise/reading-desk";
import { IncompleteDialog } from "@/components/exercise/incomplete-dialog";
import { sessionArgs } from "@/lib/study-session";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, CircleUserRound, Clock3, Timer, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { useDraftGuard } from "@/components/ui/use-draft-guard";
import { Notice } from "@/components/ui/states";
import { submitDiagnosticAction } from "@/app/actions";
import { countEnglishWords } from "@/domain/text-self-check";
import type { DiagnosticQuestionView } from "@/services/diagnostic";
import { DIMENSION_LABELS } from "@/domain/types";
import { cn } from "@/lib/utils";
import type { DiagnosticAnswerInput } from "@/types/actions";

const diagnosticDraft = z.object({
  index: z.number().int().nonnegative(),
  flags: z.record(z.string(), z.boolean()),
  largePrint: z.boolean(),
  answers: z.record(z.string(), z.object({
    choiceId: z.string().nullable(), text: z.string(), skipped: z.boolean(),
  })),
});
type DiagnosticDraft = z.infer<typeof diagnosticDraft>;
type Answer = DiagnosticDraft["answers"][string];

function decodeDiagnostic(raw: unknown, items: DiagnosticQuestionView[]): DiagnosticDraft | null {
  const result = diagnosticDraft.safeParse(raw);
  if (!result.success) return null;
  const draft = result.data;
  const byId = new Map(items.map(item => [item.id, item]));
  if (!items[draft.index] || Object.keys(draft.flags).some(id => !byId.has(id))) return null;
  for (const [id, answer] of Object.entries(draft.answers)) {
    const item = byId.get(id);
    if (!item) return null;
    if (item.type === "mcq" && answer.text !== "") return null;
    if (answer.choiceId !== null && !item.choices?.some(choice => choice.id === answer.choiceId)) return null;
  }
  return draft;
}

function itemStatus(answer?: Answer): "已跳过" | "已作答" | "未作答" {
  if (answer?.skipped) return "已跳过";
  return answer?.choiceId || answer?.text.trim() ? "已作答" : "未作答";
}

export function DiagnosticRunner({ items, minutes, member, includesListening, identity }: {
  identity?: DraftIdentity;
  items: DiagnosticQuestionView[]; minutes?: number; member?: boolean; includesListening?: boolean;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = useAnswerDraft<DiagnosticDraft>(identity,
    { index: 0, answers: {}, flags: {}, largePrint: false }, raw => decodeDiagnostic(raw, items));
  const { index, answers, flags, largePrint } = draft.value;
  const [confirming, setConfirming] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error || conflict) errorRef.current?.scrollIntoView?.({ block: "center" });
  }, [error, conflict]);

  const current = items[index];
  const answer = answers[current.id] ?? { choiceId: null, text: "", skipped: false };
  const isLast = index === items.length - 1;
  const statuses = items.map((item) => itemStatus(answers[item.id]));
  const answered = statuses.filter((status) => status === "已作答").length;
  const available = items.length;
  const skipped = statuses.filter((status) => status === "已跳过").length;
  const remaining = available - answered;
  useDraftGuard((!draft.saved || conflict) && Object.values(answers).some(answer => answer.choiceId || answer.text.trim()));
  const locked = busy || conflict;

  function update(next: Partial<Answer>) {
    setConfirming(false);
    setError(null);
    draft.patch({ answers: { ...answers, [current.id]: { ...answer, ...next } } });
  }

  function go(to: number) {
    setConfirming(false);
    setError(null);
    draft.patch({ index: to });
    // 翻过长阅读后，把读屏焦点和视口一起移回新题的开头。
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      if ((heading.current?.getBoundingClientRect().top ?? 0) < 88) {
        heading.current?.scrollIntoView?.({ block: "start" });
      }
    });
  }

  function handleSubmit() {
    if (locked || answered === 0) return;
    if (remaining && !confirming) {
      setConfirming(true);
      return;
    }
    setError(null);
    setConfirming(false);

    startTransition(async () => {
      try {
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

        const result = await submitDiagnosticAction({ answers: payload }, ...sessionArgs());
        if (!result.ok) {
          setError(result.error);
          return;
        }
        draft.finish();
        if (result.data.conflict) {
          setConflict(true);
          return;
        }
        router.push("/diagnostic/result");
      } catch {
        setError("暂时无法确认提交结果。你的作答还在本页，请保持页面打开，恢复连接后再次提交。相同答卷只记一次。");
      }
    });
  }

  const reading = current.dimension === "reading" && !!current.passage;
  const cells = items.map((item, i) => ({
    number: i + 1, state: statuses[i], marked: flags[item.id],
    label: `第 ${i + 1} 题，${DIMENSION_LABELS[item.dimension]}，${statuses[i]}${flags[item.id] ? "，已标记" : ""}`,
  }));
  const navigation = { cells, index, go, disabled: busy };
  const duration = current.estimatedSeconds % 60 === 0 ? `${current.estimatedSeconds / 60} 分钟` : `${current.estimatedSeconds} 秒`;
  const difficulty = (
    <span className="inline-flex items-center gap-1.5">
      难度<span className="sr-only">{current.difficulty} / 3</span>
      <span aria-hidden className="flex items-end gap-0.5">
        {[1, 2, 3].map(level => (
          <span key={level} className={cn("w-1 rounded-full", level <= current.difficulty ? "bg-accent" : "bg-edge-strong")}
            style={{ height: level * 4 + 2 }} />
        ))}
      </span>
    </span>
  );
  const submit = {
    onClick: handleSubmit, disabled: !answered || locked || confirming,
    loading: busy, loadingText: "整理作答…",
  };
  const sheet = (
    <QuestionSheet>
      <QuestionHeading meta={
        <>
          <FlagButton marked={!!flags[current.id]} disabled={busy}
            onClick={() => draft.patch({ flags: { ...flags, [current.id]: !flags[current.id] } })} />
          <QuestionPicker {...navigation} always={reading} />
        </>
      }>
        <h2 ref={heading} tabIndex={-1} className="scroll-mt-24 outline-none" aria-live="polite">第 {index + 1} / {items.length} 题</h2>
        <span className="hidden rounded-md bg-accent-soft px-2 py-1 text-[13px] min-[390px]:inline">{DIMENSION_LABELS[current.dimension]}</span>
      </QuestionHeading>

      <div key={current.id} className="question-body">
        <h3 id="diagnostic-prompt" className={cn("mb-5", reading ? "question-stem" : "exercise-prompt")}
          lang={/[\u4e00-\u9fff]/.test(current.prompt) ? "zh-CN" : "en"}>
          {current.prompt}
        </h3>
        {current.passage && !reading && <p className="mb-4 rounded-md bg-surface px-4 py-3 leading-relaxed whitespace-pre-line">
          {current.passage}
        </p>}
        {current.type === "mcq" && current.choices ? (
          <fieldset className="min-w-0 space-y-2.5" disabled={locked} aria-describedby="diagnostic-prompt">
            <legend className="sr-only">选择一个答案</legend>
            {current.choices.map(choice => (
              <AnswerChoice key={choice.id} letter={choice.id.toUpperCase()} text={choice.label} lang="en"
                radio={{ name: `q-${current.id}`, value: choice.id, selected: !answer.skipped && answer.choiceId === choice.id }}
                onChoose={() => update({ choiceId: choice.id, skipped: false })} disabled={locked} />
            ))}
          </fieldset>
        ) : (
          <>
            <Textarea aria-labelledby="diagnostic-prompt" rows={current.dimension === "writing" ? 8 : 4}
              value={answer.text} readOnly={conflict} disabled={busy} className="text-base"
              onChange={event => update({ text: event.target.value, skipped: false })}
              placeholder={current.dimension === "writing" ? "用英文作答，提交后可核对原稿。" : "写出你的英文译文。"} />
            <p className="tabular mt-1 text-right text-[13px] text-content-soft">
              {countEnglishWords(answer.text)} 词
              {current.dimension === "writing" ? " · 目标 60–90 词" : null}
            </p>
          </>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-content-soft">
          {difficulty}
          <span className="inline-flex items-center gap-1"><Timer aria-hidden size={15} />建议 {duration}</span>
          <span className={cn("tabular ml-auto", !reading && "min-[960px]:hidden")} role="status">已答 {answered}/{available}</span>
        </div>
        {answer.skipped && <p role="status" className="mt-3 text-sm text-warn">已跳过。恢复作答或修改答案后，这题才会提交。</p>}
        {error && <div ref={errorRef}><Notice tone="danger" className="mt-4" title="提交提示">{error}</Notice></div>}
        {conflict && <div ref={errorRef}><Notice tone="warn" className="mt-4" title="已有一份初诊结果">
          本页作答与先前提交的内容不同，已保留先提交的答卷。离开前请复制本页需要保留的文字。
          <Link className="mt-1 flex min-h-11 items-center font-semibold text-accent underline underline-offset-4"
            href="/diagnostic/result" target="_blank" rel="noopener noreferrer">在新窗口查看已保存的结果</Link>
        </Notice></div>}
        {isLast && !answered && <p className="mt-4 text-sm text-content-soft">至少作答一题才能提交。</p>}
      </div>
      <QuestionActions index={index} total={items.length} go={go} disabled={busy}
        last={<Button {...submit}>提交诊断</Button>}>
        <Button variant="ghost" disabled={locked} onClick={() => {
          update({ skipped: !answer.skipped });
          if (!answer.skipped && !isLast) go(index + 1);
        }}>{answer.skipped ? "恢复作答" : "跳过这题"}</Button>
      </QuestionActions>
    </QuestionSheet>
  );

  return (
    <div className="exercise-view">
      <ExerciseBar title="能力诊断" progress={{ value: answered, total: available, compact: !reading }}>
        {!conflict && <DraftIndicator status={draft.status} />}
        {minutes && <span className="hidden items-center gap-1.5 min-[800px]:inline-flex"><Clock3 size={15} aria-hidden />约 {minutes} 分钟</span>}
        {!isLast && <Button {...submit} variant="ghost" aria-label={busy ? undefined : "提前提交诊断"} className="min-h-11 px-2 text-[13px] whitespace-nowrap">
          <span>提前提交<span className="max-[389px]:sr-only">诊断</span></span>
        </Button>}
        {member && <Link prefetch={false} href="/account" title="我的账号" aria-label="我的账号" className="grid size-11 place-items-center">
          <CircleUserRound size={20} aria-hidden />
        </Link>}
      </ExerciseBar>

      {reading ? (
        <ReadingDesk material={
          <article className="mx-auto max-w-[72ch]">
            <div className="mb-4 flex items-center justify-between border-b border-edge pb-2 text-sm font-semibold text-accent">
              <h2 className="flex items-center gap-2"><BookOpen size={17} aria-hidden />阅读原文</h2>
              <button type="button" aria-pressed={largePrint} className="inline-flex min-h-11 items-center gap-1.5 px-2 text-content-soft"
                onClick={() => draft.patch({ largePrint: !largePrint })}><Type size={16} aria-hidden />{largePrint ? "标准字号" : "大字阅读"}</button>
            </div>
            <div lang="en" className={cn("prose-reading", largePrint && "text-xl leading-[1.85]")}>
              {current.passage?.split(/\n\n+/).map((paragraph, i) => <p key={i}>{paragraph}</p>)}
            </div>
          </article>
        }>{sheet}</ReadingDesk>
      ) : (
        <ExerciseLayout side={<QuestionMap {...navigation}>
          <p className="exercise-note">没把握可以先标记，交卷前点题号回看。写作和翻译保留原稿。{!includesListening && "本次不评估听力。"}</p>
        </QuestionMap>}>
          {sheet}
          <p className="mt-4 px-2 text-[13px] leading-relaxed text-content-soft min-[960px]:hidden">
            共 {available} 题{minutes ? `，约 ${minutes} 分钟` : ""}。{!includesListening && "本次不评估听力。"}可在答题卡补答。
          </p>
        </ExerciseLayout>
      )}
      <IncompleteDialog open={confirming} close={() => setConfirming(false)} remaining={remaining}
        revisit={() => go(statuses.findIndex(status => status === "未作答" || status === "已跳过"))} submit={handleSubmit}>
        其中 {skipped} 题已跳过。提交后无法补答，未答题不会计错。
      </IncompleteDialog>
    </div>
  );
}
