"use client";

import { CompletedSentence } from "./completed-sentence";
import { useState } from "react";
import { ChevronRight, Eye } from "lucide-react";
import { QuestionGrid } from "@/components/exercise/question-map";
import { QuestionHeading, QuestionSheet } from "@/components/exercise/workspace";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/states";
import { SKILL_LABELS, type Skill } from "@/domain/types";

export interface DueItem {
  id: string;
  prompt: string;
  skill: Skill;
  dueOn: string;
  check?: { word: string; explanation: string };
}

export function ReviewExercise({ items, reviewed, onToggle, disabled }: {
  items: DueItem[];
  reviewed: Set<string>;
  onToggle: (id: string) => void;
  disabled: boolean;
}) {
  const [current, setCurrent] = useState<string>();
  const [revealed, setRevealed] = useState<string>();
  if (items.length === 0) {
    return <Notice tone="info" title="这项复习暂时没有待处理内容">返回今日计划，继续下一步。</Notice>;
  }

  const index = Math.max(0, items.findIndex(item => item.id === current));
  const item = items[index];
  const solution = revealed === item.id || reviewed.has(item.id) ? item.check : undefined;
  const cells = items.map((entry, i) => {
    const state = reviewed.has(entry.id) ? "已核对" : "待核对";
    return { number: i + 1, state, label: `第 ${i + 1} 项，${state}` } as const;
  });
  function go(i: number) {
    if (disabled || !items[i] || index === i) return;
    setCurrent(items[i].id);
    setRevealed(undefined);
  }

  return (
    <QuestionSheet>
      <QuestionHeading meta={<span className="text-[13px] text-content-soft">{item.check ? "词汇" : SKILL_LABELS[item.skill]} · 到期 {item.dueOn}</span>}>
        <h2 aria-live="polite">第 {index + 1} / {items.length} 项</h2>
      </QuestionHeading>
      {items.length > 1 && <QuestionGrid cells={cells} index={index} go={go} disabled={disabled} />}
      <div key={item.id} className="question-body mt-4 [overflow-wrap:anywhere]">
        <p className="text-sm leading-relaxed text-content-soft">
          {item.check ? "读例句，先回忆空缺的词，再核对答案。" : "先回忆答案或错因，再对照原练习。"}
        </p>
        <p lang={item.check ? "en" : undefined} className="exercise-prompt my-4">
          {solution ? <CompletedSentence prompt={item.prompt} word={solution.word} /> : item.prompt}
        </p>
        {item.check && !solution && (
          <Button variant="secondary" className="min-h-11" disabled={disabled}
            onClick={() => setRevealed(item.id)} icon={<Eye className="size-4" aria-hidden />}>
            核对答案
          </Button>
        )}
        {solution && <p role="status" className="rounded-md bg-accent-soft px-4 py-3 text-[15px] leading-relaxed text-content">
          {solution.explanation}
        </p>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium has-disabled:cursor-default has-disabled:text-content-faint">
            <input type="checkbox" checked={reviewed.has(item.id)} disabled={disabled || (!!item.check && !solution)}
              onChange={() => onToggle(item.id)} className="size-5 shrink-0 accent-accent" />
            我已核对
          </label>
          {index + 1 < items.length && <Button variant="ghost" className="min-h-11" disabled={disabled} onClick={() => go(index + 1)}>
            下一项 <ChevronRight aria-hidden size={16} />
          </Button>}
        </div>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-content-soft">只记录勾选的项目，未勾选的保留在队列里。本次复习不计分。</p>
    </QuestionSheet>
  );
}
