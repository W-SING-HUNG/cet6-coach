"use client";

import { AlertTriangle, CheckCircle2, Send } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";
import { cn } from "@/lib/client-utils";

/** 交卷会写入独立记录。提交中禁止关闭，未答题可在确认前跳转。 */
export function SubmitDialog({
  plannedMinutes,
  total,
  answered,
  marked,
  unansweredIndexes,
  pending,
  onJump,
  onCancel,
  onConfirm,
}: {
  total: number;
  answered: number;
  marked: number;
  unansweredIndexes: Array<{ position: number; number: number | null }>;
  pending: boolean;
  onJump: (position: number) => void;
  onCancel: () => void;
  plannedMinutes?: number;
  onConfirm: (confirmedMinutes?: number) => void;
}) {
  const unanswered = total - answered;
  const [minutes, setMinutes] = useState(String(plannedMinutes ?? ""));
  const invalid = plannedMinutes !== undefined && (!Number.isInteger(Number(minutes)) ||
    Number(minutes) < 1 || Number(minutes) > 600);

  return (
    <StudyDialog open busy={pending} dismissOutside={false} onOpenChange={open => { if (!open) onCancel(); }}>
      <div
        className={cn(
          "flex items-center gap-2 border-b border-edge px-5 py-3.5",
          unanswered > 0 && "bg-warn-soft",
        )}
      >
        {unanswered > 0 ? (
          <AlertTriangle className="size-4 shrink-0 text-warn" />
        ) : (
          <CheckCircle2 className="size-4 shrink-0 text-succ" />
        )}
        <StudyDialogTitle className="text-lg font-semibold text-content">
          确认交卷？
        </StudyDialogTitle>
      </div>

      <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
        {/* 统计：三个数并列，未答用警示色 */}
        <dl className="grid grid-cols-3 gap-2 text-center">
          <Stat label="已作答" value={answered} />
          <Stat
            label="未作答"
            value={unanswered}
            tone={unanswered > 0 ? "warn" : "neutral"}
          />
          <Stat label="已标记" value={marked} tone={marked > 0 ? "warn" : "neutral"} />
        </dl>
        {plannedMinutes !== undefined && (
          <div className="mt-4 text-sm text-content">
            <label className="flex flex-wrap items-center gap-2 font-medium">
              实际用时（分钟）
              <input type="number" min={1} max={600} required value={minutes} disabled={pending}
                onChange={event => setMinutes(event.target.value)} aria-invalid={invalid}
                className="h-11 w-24 rounded-md border border-edge-strong bg-surface-raised px-3" />
            </label>
            <p className="mt-1 text-[13px] text-content-soft">已累计本轮用时，暂停时间已扣除。可按实际分钟数修正，保存后调整今日剩余练习。</p>
            {invalid && <p role="alert" className="text-warn">请填 1 到 600 的整数分钟。</p>}
          </div>
        )}

        {unanswered > 0 ? (
          <div className="mt-4">
            <p className="text-[13px] font-medium text-warn">
              还有 {unanswered} 题没有作答：
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {unansweredIndexes.map(({ position, number }) => (
                <li key={position}>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => onJump(position)}
                    className="tabular inline-flex h-11 min-w-11 items-center justify-center rounded-sm border border-warn/40 bg-surface-raised px-2 text-[13px] font-medium text-warn transition-colors hover:bg-warn-soft disabled:opacity-50"
                  >
                    {number ?? position + 1}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] leading-relaxed text-content-soft">
              点题号可以直接跳过去作答。
            </p>
          </div>
        ) : (
          <p className="mt-4 text-[13px] text-content-soft">全部题目都已作答。</p>
        )}

        {/*
          语义必须精确：未作答**不计为错误**，但它确实被系统记录
          （写下一条 `answer.skipped` 观测）。
          说成"没有产生证据"是自相矛盾的 —— 见措辞门禁。
        */}
        <p className="mt-4 border-t border-edge pt-3 text-[13px] leading-relaxed text-content-soft">
          未作答不计为错误，也不产生正确/错误的能力证据；系统只记录这题未作答。
          交卷后这次训练即告完成，并留下一条独立记录。之后可以重做，但不会覆盖这次结果。
          <span className="mt-1.5 block text-content-faint">
            交卷之前不会显示答案 —— 提前看到答案会让这次训练失去意义。
          </span>
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-edge px-5 py-4">
        <Button
          onClick={() => onConfirm(plannedMinutes === undefined ? undefined : Number(minutes))}
          disabled={invalid}
          loading={pending}
          loadingText="判分中…"
          icon={<Send className="size-4" />}
        >
          确认交卷
        </Button>
        <Button data-initial-focus variant="secondary" onClick={onCancel} disabled={pending}>
          继续作答
        </Button>
      </div>
    </StudyDialog>
  );
}

function Stat({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: number;
  tone?: "neutral" | "warn";
}) {
  return (
    <div
      className={cn(
        "rounded-md border px-2 py-2.5",
        tone === "warn" ? "border-warn/30 bg-warn-soft" : "border-transparent bg-surface-sunken",
      )}
    >
      <dd
        className={cn(
          "tabular text-xl font-semibold",
          tone === "warn" ? "text-warn" : "text-content",
        )}
      >
        {value}
      </dd>
      <dt className="mt-0.5 text-xs text-content-faint">{label}</dt>
    </div>
  );
}
