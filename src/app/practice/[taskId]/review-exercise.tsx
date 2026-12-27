"use client";

import { CompletedSentence } from "./completed-sentence";
import { useRef, useState } from "react";
import { ChevronRight, Eye } from "lucide-react";
import { QuestionGrid } from "@/components/exercise/question-map";
import { QuestionHeading, QuestionSheet } from "@/components/exercise/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { SKILL_LABELS, type Skill } from "@/domain/types";
import { RECALL_WORD_LIMIT, wordRecallGap } from "@/domain/review-deck";

export interface DueItem {
  id: string;
  prompt: string;
  skill: Skill;
  dueOn: string;
  check?: { word: string; explanation: string; nextDays: number };
}

export function ReviewExercise({ items, reviewed, onToggle, words, onWord, disabled }: {
  items: DueItem[];
  reviewed: Set<string>;
  onToggle: (id: string) => void;
  words: Record<string, string>;
  onWord: (id: string, word: string) => void;
  disabled: boolean;
}) {
  const [current, setCurrent] = useState<string>();
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const checkbox = useRef<HTMLInputElement>(null);
  if (items.length === 0) {
    return <Notice tone="info" title="这项复习暂时没有待处理内容">返回今日计划，继续下一步。</Notice>;
  }

  const index = Math.max(0, items.findIndex(item => item.id === current));
  const item = items[index];
  const solution = revealed.has(item.id) ? item.check : undefined;
  const draft = words[item.id] ?? "";
  const gap = solution ? wordRecallGap(draft, solution) : 1;
  const unchecked = items.filter(entry => !reviewed.has(entry.id) && words[entry.id]?.trim());
  const cells = items.map((entry, i) => {
    const state = reviewed.has(entry.id) ? "已核对" : "待核对";
    return { number: i + 1, state, label: `第 ${i + 1} 项，${state}` } as const;
  });
  function go(i: number) {
    if (disabled || !items[i] || index === i) return;
    setCurrent(items[i].id);
  }
  function reveal() {
    if (disabled || !item.check || solution) return;
    setRevealed(previous => new Set(previous).add(item.id));
    requestAnimationFrame(() => checkbox.current?.focus({ preventScroll: true }));
  }

  return (
    <QuestionSheet>
      <QuestionHeading meta={<span className="text-[13px] text-content-soft">{item.check ? "词汇" : SKILL_LABELS[item.skill]} · 到期 {item.dueOn}</span>}>
        <h2 aria-live="polite">第 {index + 1} / {items.length} 项</h2>
      </QuestionHeading>
      {items.length > 1 && <QuestionGrid cells={cells} index={index} go={go} disabled={disabled} />}
      <div key={item.id} className="question-body mt-4 [overflow-wrap:anywhere]">
        <p className="text-sm leading-relaxed text-content-soft">
          {item.check ? solution ? "对照原句，核对用词。" : "试填空缺的原词。想不起来可以直接核对。" : "先回忆答案或错因，再对照原练习。"}
        </p>
        <p id="recall-prompt" lang={item.check ? "en" : undefined} className="exercise-prompt my-4">
          {solution ? <CompletedSentence prompt={item.prompt} word={solution.word} /> : item.prompt}
        </p>
        {item.check && !solution && (
          <div className="flex items-center gap-2">
            <Input value={draft} onChange={event => onWord(item.id, event.target.value)}
              aria-label="回忆原词" aria-describedby="recall-prompt" placeholder="填入单词"
              maxLength={RECALL_WORD_LIMIT} spellCheck={false} autoComplete="off" autoCorrect="off"
              autoCapitalize="none" enterKeyHint="done" disabled={disabled}
              className="h-11 min-w-0 flex-1 text-base" onKeyDown={event => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  reveal();
                }
              }} />
            <Button variant="secondary" className="min-h-11 shrink-0" disabled={disabled}
              onClick={reveal} icon={<Eye className="size-4" aria-hidden />}>
              核对答案
            </Button>
          </div>
        )}
        {solution && (
          <div id="recall-result" role="status" className="space-y-1.5 text-sm leading-relaxed">
            <p>{gap > 1 ? "与原词一致" : draft.trim() ? <>你填了 <bdi lang="en">{draft.trim()}</bdi>，与原词不同</> : "本次直接看了答案"}</p>
            <p className="rounded-md bg-accent-soft px-4 py-3 text-[15px] text-content">{solution.explanation}</p>
            <p className="text-content-soft">勾选并保存后，{gap === 1 ? "明天" : `${gap} 天后`}到期。</p>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium has-disabled:cursor-default has-disabled:text-content-faint">
            <input ref={checkbox} type="checkbox" checked={reviewed.has(item.id)} disabled={disabled || (!!item.check && !solution)}
              aria-describedby={solution ? "recall-result" : undefined}
              onChange={() => onToggle(item.id)} className="size-5 shrink-0 accent-accent" />
            我已核对
          </label>
          {index + 1 < items.length && <Button variant="ghost" className="min-h-11" disabled={disabled} onClick={() => go(index + 1)}>
            下一项 <ChevronRight aria-hidden size={16} />
          </Button>}
        </div>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
        {reviewed.size > 0 && unchecked.length > 0
          ? `还有 ${unchecked.length} 项已填词、未勾选。只更新已勾选的复习安排。`
          : "未勾选的项目留在队列中。复习不计分。"}
      </p>
    </QuestionSheet>
  );
}
