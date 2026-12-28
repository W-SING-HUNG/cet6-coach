"use client";

import { ProgressFill } from "@/components/ui/progress-fill";
import { sessionArgs } from "@/lib/study-session";
import { useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Clock, Minus, Moon, Pencil, Plus, RotateCcw, X } from "lucide-react";
import { Notice } from "@/components/ui/states";
import { Input } from "@/components/ui/field";
import { StudySlider } from "@/components/ui/study-slider";
import { Button } from "@/components/ui/button";
import { SavedMark } from "@/components/ui/saved-mark";
import { useValueMotion } from "@/components/ui/study-motion";
import { setTodayMinutesAction, regeneratePlanAction } from "@/app/actions";
import { cn, minutesLabel } from "@/lib/utils";

const PRESETS = [30, 60, 90] as const;
const INTENSIVE_PRESETS = [60, 90, 180] as const;

export function TimeAdjuster({
  date,
  intensive = false,
  embedded = false,
  availableMinutes,
  regularMinutes,
  isShortDay,
  plannedMinutes,
  completedMinutes,
}: {
  date: string;
  intensive?: boolean;
  embedded?: boolean;
  availableMinutes: number;
  regularMinutes: number;
  isShortDay: boolean;
  plannedMinutes: number;
  completedMinutes: number;
}) {
  const router = useRouter();
  // The rest-day panel already has its own disclosure.
  const [showOptions, setShowOptions] = useState(false);
  const expanded = embedded || showOptions;
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [shown, setShown] = useOptimistic(availableMinutes);
  const [draft, setDraft] = useState<string | null>(null);
  const [selection, setSelection] = useState<number | null>(null);
  const display = selection ?? shown;
  const rangeMax = Math.max(intensive ? 240 : 180, Math.ceil(shown / 60) * 60);
  const editButton = useRef<HTMLButtonElement>(null);
  const amount = useValueMotion<HTMLSpanElement>(availableMinutes);
  const remaining = Math.max(0, plannedMinutes - completedMinutes);
  const unallocated = Math.max(0, availableMinutes - plannedMinutes);
  const valid = draft !== "" && Number.isInteger(Number(draft)) && Number(draft) >= 0 && Number(draft) <= 600;

  const preview = draft !== null && valid && Number(draft) !== availableMinutes ? Number(draft) : selection;
  const previousPlan = preview !== null || pending;

  const showFreeTime = !previousPlan && completedMinutes === 0;
  const simpleHint = !embedded && !previousPlan && !notice && draft === null && shown === regularMinutes && !isShortDay && completedMinutes === 0;

  function timeHint() {
    if (preview !== null) {
      return preview > completedMinutes
        ? `调整后最多还可安排 ${minutesLabel(preview - completedMinutes)}。`
        : "调整后不再安排新任务，保留已完成记录。";
    }
    if (shown !== regularMinutes) {
      return regularMinutes > 0 ? `常规 ${regularMinutes} 分钟，本次只调整今天。` : "常规安排是休息，本次只调整今天。";
    }
    if (isShortDay && shown > 0) return "今天时间少，先做排得下的重点任务。";
    if (completedMinutes > 0) return `今天已用约 ${minutesLabel(completedMinutes)}，计入总时间。`;
    return "仅调整今天的安排";
  }

  function closeEditor() {
    setDraft(null);
    editButton.current?.focus();
  }

  // null 恢复常规时间，undefined 只重排，显式 0 表示结束今天。
  function apply(minutes?: number | null) {
    if (pending) return;
    setSelection(null);
    setError(null);
    setNotice("");
    if (draft !== null) closeEditor();
    startTransition(async () => {
      if (minutes !== undefined) setShown(minutes ?? regularMinutes);
      try {
        const result = minutes === undefined
          ? await regeneratePlanAction(date, ...sessionArgs())
          : await setTodayMinutesAction(minutes, { date, minutes: availableMinutes }, ...sessionArgs());
        if (!result.ok) {
          setError(result.error);
        } else {
          setNotice(minutes === undefined ? "已重新安排今天的任务。" : "已更新今天的计划。");
        }
      } catch {
        setError("暂时无法确认是否保存成功，请刷新后核对今天的安排。");
      }
      router.refresh();
    });
  }

  return (
    <div className={embedded ? "time-control pt-3" : "time-control coach-panel rounded-lg border border-edge bg-surface-raised px-4 py-2 lg:px-5 lg:pt-5 lg:pb-2"}>
      <h2 className="flex items-center gap-2 text-base max-lg:sr-only font-semibold text-content">
        <Clock className="size-5 text-accent" aria-hidden />
        今天有多少时间
      </h2>
      <div className="flex items-center justify-between gap-2 lg:mt-3">
        <button
          type="button"
          disabled={pending || selection !== null || draft !== null || shown === 0}
          onClick={() => apply(Math.max(0, shown - 10))}
          aria-label="减少 10 分钟"
          className="grid size-11 place-items-center rounded-full bg-surface text-content-soft transition-colors hover:bg-accent-soft hover:text-accent disabled:opacity-50"
        >
          <Minus className="size-4" aria-hidden />
        </button>
        <button
          ref={editButton}
          type="button"
          aria-label={`当前 ${display} 分钟，手动输入时间`}
          aria-expanded={draft !== null}
          disabled={pending}
          onClick={() => {
            setNotice("");
            setError(null);
            setSelection(null);
            setDraft(draft === null ? String(display) : null);
          }}
          className="group inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-sm sm:px-2 transition-colors hover:bg-accent-soft"
        >
          <span className="text-[13px] text-content-soft lg:hidden">今日可用</span>
          <span ref={amount} className="tabular text-2xl leading-none lg:text-3xl font-semibold text-content">{display}</span>
          <span className="text-[13px] text-content-soft">分钟</span>
          <Pencil className="hidden size-3.5 text-content-faint min-[375px]:block group-hover:text-accent" aria-hidden />
        </button>
        <button
          type="button"
          disabled={pending || selection !== null || draft !== null || shown >= 600}
          onClick={() => apply(Math.min(600, shown + 10))}
          aria-label="增加 10 分钟"
          className="grid size-11 place-items-center rounded-full bg-surface text-content-soft transition-colors hover:bg-accent-soft hover:text-accent disabled:opacity-50"
        >
          <Plus className="size-4" aria-hidden />
        </button>
      </div>

      {draft !== null ? (
        <form
          className="mt-3 rounded-sm bg-surface p-3"
          onKeyDown={(event) => {
            if (event.key === "Escape") closeEditor();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) apply(Number(draft));
          }}
        >
          <label className="text-[13px] text-content-soft" htmlFor="today-minutes">今天可用的总时间（分钟）</label>
          <div className="mt-2 flex items-center gap-2">
            <Input
              id="today-minutes"
              className="min-w-0 text-base"
              type="number" min={0} max={600} step={1} required inputMode="numeric"
              autoFocus onFocus={(event) => event.target.select()}
              value={draft} onChange={(event) => setDraft(event.target.value)}
              aria-invalid={!valid} aria-describedby="time-limit"
            />
            <Button type="submit" className="shrink-0 px-3" disabled={!valid} icon={<Check className="size-4" aria-hidden />}>应用</Button>
            <Button variant="ghost" className="size-11 shrink-0 px-0" aria-label="取消修改时间" onClick={closeEditor}>
              <X className="size-4" aria-hidden />
            </Button>
          </div>
          <p id="time-limit" className={cn("mt-2 text-xs", valid ? "text-content-soft" : "text-danger")}>
            请输入 0 到 600 之间的整数，0 表示今天休息。
          </p>
        </form>
      ) : (
        <div className={cn("mt-2", !expanded && "max-lg:hidden")}>
          <StudySlider label="调整今天可用的分钟数" max={rangeMax}
            value={display} valueText={display === 0 ? "今天休息" : minutesLabel(display) + (selection === null ? "" : "，" + timeHint())}
            ticks={Array.from({ length: 1 + rangeMax / 60 }, (_, i) => i * 60)}
            disabled={pending}
            onChange={value => {
              setSelection(value === shown ? null : value);
              setNotice("");
              setError(null);
            }}
            onCancel={() => setSelection(null)}
          />
          {selection !== null ? (
            <div className="mt-1 flex items-center justify-between gap-1 text-xs text-content-soft">
              <span>原定 {shown} 分钟</span>
              <Button variant="ghost" onClick={() => setSelection(null)}>取消</Button>
              <Button onClick={() => apply(selection)}>{selection ? "应用" : "今天休息"}</Button>
            </div>
          ) : (
            <div className="mt-1 grid grid-cols-3 gap-2">
              {(intensive ? INTENSIVE_PRESETS : PRESETS).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={pending}
                  aria-pressed={shown === preset}
                  onClick={() => apply(preset)}
                  className={cn(
                    "tabular min-h-11 rounded-sm border text-[13px] font-medium transition-colors",
                    shown === preset
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-edge text-content-soft hover:border-accent/60 hover:text-accent",
                    pending && "cursor-not-allowed opacity-55",
                  )}
                >
                  {preset} 分钟
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!embedded && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 lg:mt-2">
          {simpleHint && <p className="hidden text-[13px] text-content-soft lg:block">{timeHint()}</p>}
          <button type="button" aria-expanded={expanded} className="group inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-accent lg:hidden"
            onClick={() => { setSelection(null); setShowOptions(!showOptions); }}>
            {expanded ? "收起选项" : "调整今日时间"}
            <ChevronDown aria-hidden className="size-4 group-aria-expanded:rotate-180 motion-safe:transition-transform" />
          </button>
          <button
            type="button"
            disabled={pending || selection !== null || draft !== null || shown === 0}
            onClick={() => apply(0)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-sm bg-surface px-3 text-[13px] font-medium text-content transition-colors hover:bg-accent-soft hover:text-accent disabled:opacity-50"
          >
            <Moon className="size-4" aria-hidden />
            {completedMinutes > 0 ? "今天就到这里" : "今天没时间"}
          </button>
          {shown !== regularMinutes ? (
            <button
              type="button"
              disabled={pending || selection !== null || draft !== null}
              onClick={() => apply(null)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-[13px] font-medium text-accent hover:underline disabled:opacity-50"
            >
              <RotateCcw className="size-3.5" aria-hidden />
              {regularMinutes === 0 ? "恢复今天休息" : "恢复常规时间"}
            </button>
          ) : null}
        </div>
      )}

      <div className={cn("time-hint mt-2 text-[13px] leading-relaxed", simpleHint && "lg:hidden", !expanded && !pending && !notice && draft === null && "max-lg:hidden")}>
        <p role="status" className="flex items-center gap-1.5 text-accent empty:hidden">
          {pending ? "正在更新今天的计划…" : notice && <><SavedMark />{notice}</>}
        </p>
        {!pending && !notice && <p className="text-content-soft">{timeHint()}</p>}
      </div>

      {(!embedded || completedMinutes > 0) && <dl className={cn("budget-values mt-3 grid grid-cols-2 gap-2 border-t border-edge pt-3 text-[13px]", !expanded && "max-lg:hidden")}>
        <div>
          <dt className="text-content-faint">{previousPlan ? "原计划占用" : "计划占用"}</dt>
          <dd className="tabular mt-1 font-medium text-content">{minutesLabel(plannedMinutes)}</dd>
        </div>
        <div className="border-l border-edge pl-3">
          <dt className="text-content-faint">{previousPlan ? "原计划剩余" : showFreeTime ? "可自由安排" : "剩余任务预计"}</dt>
          <dd className="tabular mt-1 font-medium text-content">{minutesLabel(showFreeTime ? unallocated : remaining)}</dd>
        </div>
        {availableMinutes > 0 && <div className="budget-track" aria-hidden>
          <ProgressFill value={plannedMinutes} total={availableMinutes} className="bg-[#488875]" />
          <ProgressFill value={completedMinutes} total={availableMinutes} />
        </div>}
      </dl>}
      {error ? <Notice tone="danger" className="mt-3">{error}</Notice> : null}
      {!embedded && (
        <div className={cn("mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1", !expanded && "max-lg:hidden")}>
          <Link href="/settings#study-weekly-rest" className="inline-flex min-h-11 items-center text-[13px] font-medium text-accent hover:underline">
            {intensive ? "调整每周休息日" : "设置常规时间和休息日"}
          </Link>
          {availableMinutes > 0 ? (
            <button
              type="button"
              disabled={pending || selection !== null || draft !== null}
              onClick={() => apply()}
              className="min-h-11 text-[13px] text-content-soft hover:underline disabled:opacity-50"
            >
              重新生成计划
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
