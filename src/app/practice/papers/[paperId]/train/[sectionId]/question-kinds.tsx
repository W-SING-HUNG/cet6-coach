"use client";

import { Eraser, Quote } from "lucide-react";
import { AnswerBank, AnswerChoice, AnswerTile } from "@/components/exercise/answer-choice";
import type { TrainingQuestionView } from "@/services/expert-training";

// Preserve the question-specific transitions. Only the option controls are shared.
interface PanelBase {
  question: TrainingQuestionView;
  value: string | null;
  disabled: boolean;
  onChoose: (questionId: string, value: string) => void;
  onCommit: (questionId: string, explicitValue?: string) => void;
}

// ---------------------------------------------------------------------------
// A. 仔细阅读：四选一 + 选项排除
// ---------------------------------------------------------------------------

export function CarefulReadingPanel({
  question,
  value,
  eliminated,
  disabled,
  onChoose,
  onCommit,
  onToggleElimination,
}: PanelBase & {
  eliminated: string[];
  onToggleElimination: (optionId: string) => void;
}) {
  return (
    <div>
      {question.stem ? (
        <p id="reading-prompt" lang="en" className="question-stem">{question.stem}</p>
      ) : null}
      <fieldset className="mt-4 min-w-0 space-y-2.5" disabled={disabled} aria-describedby={question.stem ? "reading-prompt" : undefined}>
        <legend className="sr-only">选择一个答案</legend>
        {question.options.map((option) => (
          <AnswerChoice key={option.id} letter={option.id.toUpperCase()} text={option.label} lang="en"
            radio={{ name: `q-${question.id}`, value: option.id, selected: value === option.id }}
            disabled={disabled}
            onChoose={() => {
              onChoose(question.id, option.id);
              onCommit(question.id, option.id);
            }}
            elimination={{ active: eliminated.includes(option.id), toggle: () => onToggleElimination(option.id) }}
          />
        ))}
      </fieldset>
      <p className="mt-3 flex items-start gap-2 text-[13px] leading-relaxed text-content-soft">
        <Eraser aria-hidden className="mt-0.5 size-4 shrink-0" />
        点橡皮擦可划掉或恢复选项，已选答案不变。
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// B. 长篇阅读：段落标号快选
// ---------------------------------------------------------------------------

export function MatchingPanel({
  question,
  value,
  disabled,
  paragraphLabels,
  onChoose,
  onCommit,
  onShowMaterial,
}: PanelBase & {
  paragraphLabels: string[];
  onShowMaterial?: () => void;
}) {
  return (
    <div>
      <p lang="en" className="question-stem flex gap-2.5">
        <Quote className="mt-1 size-4 shrink-0 text-accent" />
        <span className="min-w-0">{question.statement}</span>
      </p>

      <p className="mt-4 text-[13px] font-medium text-content-soft">
        这句话出自哪一个段落？
      </p>

      {/*
        段落标号快选。
        长篇阅读的作答值是**一个标号**，因此给一排字母比给一个输入框更贴近任务：
        不需要打字，不需要猜格式，也天然排除非法输入。
      */}
      <fieldset className="mt-2.5" disabled={disabled}>
        <legend className="sr-only">选择这句话所在的段落标号</legend>
        <AnswerBank paragraphs>
          {paragraphLabels.map((label) => (
            <AnswerTile key={label} text={label} paragraph disabled={disabled}
              radio={{ name: `q-${question.id}`, value: label, selected: value?.toUpperCase() === label.toUpperCase() }}
              onChoose={() => {
                onChoose(question.id, label);
                onCommit(question.id, label);
              }}
            />
          ))}
        </AnswerBank>
      </fieldset>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <p className="text-[13px] text-content-soft">
          当前选择：
          <span className="ml-1.5 font-semibold text-content">
            {value ? `段落 ${value.toUpperCase()}` : "尚未选择"}
          </span>
        </p>
        {onShowMaterial ? (
          <button
            type="button"
            onClick={onShowMaterial}
            className="ml-auto min-h-11 text-[13px] font-medium text-accent hover:underline lg:hidden"
          >
            查看原文
          </button>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// C. 选词填空：词库点选
// ---------------------------------------------------------------------------

export function BankedClozePanel({
  question,
  value,
  disabled,
  wordBank,
  usedElsewhere,
  onAssign,
  onClear,
  onShowMaterial,
}: Omit<PanelBase, "onChoose" | "onCommit"> & {
  wordBank: string[];
  /**
   * 已被**其它**空使用的词。
   *
   * 注意语义：它们**仍然可点**，因为学习者是靠点击来"把词挪过来"。
   * 这里只用来做视觉退后（"已用于其它空"），不是禁用条件。
   */
  usedElsewhere: string[];
  /**
   * 独占式分配：把词给当前空，并把其它持有者清空。
   *
   * 为什么不是 `onChoose` + `onCommit` 两次调用：
   * 那会留下"两个空同时持有同一个词"的中间态，
   * 违反"每个词至多使用一次"。
   * 转移必须在**一次**状态写入内完成，因此这里只有一个回调。
   */
  onAssign: (word: string) => void;
  onClear: () => void;
  onShowMaterial?: () => void;
}) {
  const selected = value?.trim() ?? "";

  return (
    <div>
      <div className="flex items-baseline gap-2">
        <span className="tabular text-[15px] font-semibold text-content">
          第 {question.blankId} 空
        </span>
        <span className="text-[13px] text-content-faint">
          {selected ? `已选：${selected}` : "从词库里选一个词"}
        </span>
      </div>

      <p className="mt-1.5 text-[12px] leading-relaxed text-content-faint">
        词库共 {wordBank.length} 个词，每词限用一次。点已用词会把它移到这里，原空将清空。
      </p>

      {/*
        词库常驻在作答栏。为什么不放在材料栏：
        选词是**当前动作**，它必须和"正在做的那一空"在一起；
        放远一点就变成"在两个区域之间来回看"。
      */}
      <fieldset className="mt-3" disabled={disabled}>
        <legend className="sr-only">选择要填入第 {question.blankId} 空的词</legend>
        <AnswerBank>
          {wordBank.map((word) => (
            <AnswerTile key={word} text={word} disabled={disabled}
              radio={{ name: `q-${question.id}`, value: word, selected: selected.toLowerCase() === word.toLowerCase() }}
              inUse={usedElsewhere.some(other => other.toLowerCase() === word.toLowerCase())}
              onChoose={() => onAssign(word)}
            />
          ))}
        </AnswerBank>
      </fieldset>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {selected ? (
          <button
            type="button"
            onClick={onClear}
            disabled={disabled}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-sm border border-edge-strong px-2.5 py-1.5 text-[13px] text-content-soft transition-colors hover:border-content-faint hover:text-content disabled:opacity-50"
          >
            <Eraser className="size-3.5" />
            清空这一空
          </button>
        ) : null}
        {onShowMaterial ? (
          <button
            type="button"
            onClick={onShowMaterial}
            className="ml-auto min-h-11 text-[13px] font-medium text-accent hover:underline lg:hidden"
          >
            查看原文
          </button>
        ) : null}
      </div>
    </div>
  );
}
