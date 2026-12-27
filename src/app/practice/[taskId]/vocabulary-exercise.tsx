"use client";

import { useRef, useState, type ReactNode } from "react";
import { AnswerChoice } from "@/components/exercise/answer-choice";
import { IncompleteDialog } from "@/components/exercise/incomplete-dialog";
import { FlagButton, QuestionMap, QuestionPicker } from "@/components/exercise/question-map";
import { ExerciseLayout, QuestionActions, QuestionHeading, QuestionSheet } from "@/components/exercise/workspace";
import { Button } from "@/components/ui/button";
import { ProgressFill } from "@/components/ui/progress-fill";
import type { ContentView } from "./content-view";

export function VocabularyExercise({ content, choices, onChoose, disabled, submit, canSubmit, busy, note, children }: {
  content: Extract<ContentView, { kind: "vocabulary" }>;
  choices: Record<string, string>;
  onChoose: (questionId: string, choiceId: string) => void;
  disabled: boolean;
  submit: () => void;
  canSubmit: boolean;
  busy: boolean;
  note: ReactNode;
  children?: ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const { entries } = content;
  const item = entries[index];
  const total = entries.length;
  const answered = entries.filter(entry => choices[entry.id]).length;
  const remaining = total - answered;
  const partial = remaining > 0 && answered > 0;
  const firstOpen = entries.findIndex(entry => !choices[entry.id]);

  function go(next: number) {
    if (next < 0 || next >= total || disabled) return;
    setConfirming(false);
    setIndex(next);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      if ((heading.current?.getBoundingClientRect().top ?? 0) < 88) heading.current?.scrollIntoView?.({ block: "start" });
    });
  }

  const cells = entries.map((entry, i) => {
    const state = choices[entry.id] ? "已作答" : "未作答";
    return { number: i + 1, state, marked: flags[entry.id],
      label: `第 ${i + 1} 题，${state}${flags[entry.id] ? "，已标记" : ""}` } as const;
  });
  const navigation = { cells, index, go, disabled };
  const submitButton = (
    <Button disabled={!canSubmit} loading={busy} loadingText="核对中…" onClick={() => partial ? setConfirming(true) : submit()}>
      提交作答
    </Button>
  );

  return (
    <ExerciseLayout side={<QuestionMap {...navigation}>
      <div className="exercise-note">{note}</div>
    </QuestionMap>}>
      <QuestionSheet>
        <QuestionHeading meta={<>
          <FlagButton marked={!!flags[item.id]} onClick={() => setFlags(prev => ({ ...prev, [item.id]: !prev[item.id] }))} disabled={disabled} />
          <QuestionPicker {...navigation} />
        </>}>
          <h2 tabIndex={-1} ref={heading} aria-live="polite" className="scroll-mt-24 outline-none">第 {index + 1} / {total} 题</h2>
          <span className="hidden rounded-md bg-accent-soft px-2 py-1 text-[13px] sm:inline">词汇</span>
        </QuestionHeading>
        <div key={item.id} className="question-body">
          <p className="mb-2 text-sm font-medium text-content-soft">{content.title}</p>
          <p className="exercise-prompt mb-5" id="vocabulary-prompt" lang="en">{item.sentence}</p>
          <fieldset className="min-w-0 space-y-2.5" disabled={disabled} aria-describedby="vocabulary-prompt">
            <legend className="sr-only">选择正确的词</legend>
            {item.choices.map((choice, i) => (
              <AnswerChoice key={choice.id} letter={String.fromCharCode(65 + i)} text={choice.label} lang="en"
                radio={{ name: `v-${item.id}`, value: choice.id, selected: choices[item.id] === choice.id }}
                onChoose={() => onChoose(item.id, choice.id)} disabled={disabled} />
            ))}
          </fieldset>
        </div>
        <div className="mt-4 flex items-center gap-3 min-[960px]:hidden">
          <div className="h-1 grow overflow-hidden rounded-full bg-surface-sunken" aria-hidden>
            <ProgressFill value={answered} total={total} />
          </div>
          <span role="status" className="tabular text-[13px] text-content-soft">已答 {answered}/{total}</span>
        </div>
        {children}

        <QuestionActions {...navigation} total={total} last={submitButton}>
          {remaining > 0 && firstOpen !== index && firstOpen !== index + 1 && (
            <Button variant="ghost" disabled={disabled} onClick={() => go(firstOpen)}>跳到未答题</Button>
          )}
        </QuestionActions>
      </QuestionSheet>
      {index < total - 1 && answered > 0 && (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2 px-1">
          {partial && <p className="mr-auto text-[13px] text-content-soft">
            提交后，未答的 {remaining} 题不计分。
          </p>}
          <Button variant={partial ? "ghost" : "primary"} disabled={!canSubmit} loading={busy} loadingText="核对中…"
            className="min-h-11" onClick={() => partial ? setConfirming(true) : submit()}>提交作答</Button>
        </div>
      )}
      <div className="mt-3 px-1 text-[13px] leading-relaxed text-content-soft min-[960px]:hidden">{note}</div>
      <IncompleteDialog open={confirming} close={() => setConfirming(false)} remaining={remaining} revisit={() => go(firstOpen)}
        submit={() => { setConfirming(false); submit(); }}>
        提交后本组结束。未答的题目不计分，也不进入错题复习。
      </IncompleteDialog>
    </ExerciseLayout>
  );
}
