"use client";

import { useState } from "react";
import { Bookmark, Check, Grid2X2, MinusCircle, X } from "lucide-react";
import { cn } from "@/lib/client-utils";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";
import type { GradedQuestionView } from "@/services/expert-training";

import { QuestionGrid } from "@/components/exercise/question-map";

export interface NavigatorEntry {
  questionId: string;
  number: number | null;
  index: number;
  answered: boolean;
  marked: boolean;
}

export function QuestionNavigator({
  entries,
  currentIndex,
  mode,
  results,
  onSelect,
}: {
  entries: NavigatorEntry[];
  currentIndex: number;
  /** 作答中区分 已答/未答/标记；交卷后区分 对/错/未作答。 */
  mode: "answering" | "review";
  results: GradedQuestionView[] | null;
  onSelect: (index: number) => void;
}) {
  const [open, setOpen] = useState(false);

  const answeredCount = entries.filter((entry) => entry.answered).length;
  const markedCount = entries.filter((entry) => entry.marked).length;
  const unanswered = entries.length - answeredCount;
  const current = entries[currentIndex];

  const cells = entries.map(entry => {
    const outcome = mode === "review" ? results?.[entry.index]?.outcome ?? null : null;
    const state = outcome === "correct" ? "正确" : outcome === "incorrect" ? "答错" :
      mode === "review" ? "留空" : entry.answered ? "已作答" : "未作答";
    return { label: cellLabel(entry, mode, outcome), number: entry.number ?? entry.index + 1, marked: entry.marked, state } as const;
  });

  return (
    <StudyDialog open={open} onOpenChange={setOpen} placement="navigator" trigger={
      <button type="button"
        aria-label={
          current
            ? `题目导航：第 ${current.number ?? currentIndex + 1} 题，共 ${entries.length} 题中的第 ${currentIndex + 1} 题`
            : `题目导航：共 ${entries.length} 题`
        }
        className="tabular inline-flex min-h-11 items-center gap-1 rounded-sm border border-edge bg-surface px-1.5 text-[12px] font-medium whitespace-nowrap text-content transition-colors hover:border-accent hover:text-accent aria-expanded:border-accent aria-expanded:bg-accent-soft sm:gap-1.5 sm:px-3 sm:text-[13px]"
      >
        <Grid2X2 size={15} aria-hidden />
        {mode === "review" ? "回看" : "答题卡"}
        {current && <span className="hidden text-content-soft sm:inline">· 第 {current.number ?? currentIndex + 1} 题</span>}
      </button>
    }>
      <div className="flex items-center gap-2 border-b border-edge bg-surface px-5 py-2">
        <StudyDialogTitle className="text-base font-semibold text-content" aria-label="题目导航">
          {mode === "review" ? "回看导航" : "题目导航"}
        </StudyDialogTitle>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="关闭导航"
          className="ml-auto grid size-11 place-items-center rounded-sm text-content-soft transition-colors hover:bg-surface-sunken hover:text-content"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* 摘要：直接回答"还有几题没答" */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-edge px-4 py-2.5 text-[12px]">
        {mode === "answering" ? (
          <>
            <span className="text-content-soft">
              已答 <span className="tabular font-medium text-content">{answeredCount}</span>
            </span>
            <span className={cn(unanswered > 0 ? "text-warn" : "text-content-faint")}>
              未答 <span className="tabular font-medium">{unanswered}</span>
            </span>
          </>
        ) : (
          <span className="text-content-soft">
            已提交 <span className="tabular font-medium text-content">{entries.length}</span>
          </span>
        )}
        {markedCount > 0 ? (
          <span className="inline-flex items-center gap-1 text-warn">
            <Bookmark className="size-3 fill-current" />
            标记 <span className="tabular font-medium">{markedCount}</span>
          </span>
        ) : null}
      </div>

      <div className="scroll-region min-h-0 flex-1 overflow-y-auto p-4">
        <QuestionGrid cells={cells} index={currentIndex} wide go={index => { onSelect(index); setOpen(false); }} />
      </div>

      {/* 图例：颜色与形状的含义必须在界面上可查，而不是靠猜 */}
      <div className="border-t border-edge px-4 py-2.5">
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-content-faint">
          {mode === "answering" ? (
            <>
              <Legend className="border-edge-strong bg-surface-raised" label="未作答" />
              <Legend
                className="border-accent/40 bg-accent-soft"
                label="已作答"
                icon={<Check className="size-2.5 text-accent" strokeWidth={3} />}
              />
              <Legend
                className="border-edge-strong bg-surface-raised"
                label="已标记"
                icon={<Bookmark className="size-2.5 fill-warn text-warn" />}
              />
            </>
          ) : (
            <>
              <Legend className="border-succ/40 bg-succ/10" icon={<Check className="size-3 text-succ" />} label="正确" />
              <Legend className="border-danger/40 bg-danger-soft" icon={<X className="size-3 text-danger" />} label="答错" />
              <Legend
                className="border-edge-strong bg-surface-raised"
                label="未作答"
                icon={<MinusCircle className="size-2.5" />}
              />
            </>
          )}
          <Legend className="border-content ring-2 ring-accent/30 bg-surface-raised" label="当前题" />
        </ul>
      </div>
    </StudyDialog>
  );
}

function cellLabel(
  entry: NavigatorEntry,
  mode: "answering" | "review",
  outcome: GradedQuestionView["outcome"] | null,
): string {
  const parts = [`第 ${entry.number ?? entry.index + 1} 题`];
  if (mode === "answering") {
    parts.push(entry.answered ? "已作答" : "未作答");
  } else {
    parts.push(
      outcome === "correct" ? "正确" : outcome === "incorrect" ? "答错" : outcome === "skipped" ? "未作答" : "无结果",
    );
  }
  if (entry.marked) parts.push("已标记待回看");
  return parts.join("，");
}

function Legend({
  className,
  label,
  icon,
}: {
  className: string;
  label: string;
  icon?: React.ReactNode;
}) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className={cn("grid size-4 place-items-center rounded-sm border text-[10px]", className)}
      >
        {icon}
      </span>
      {label}
    </li>
  );
}
